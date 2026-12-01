import "server-only";

import { fromUrl, type GeoTIFFImage } from "geotiff";
import { isAllowedDownloadUrl } from "@/lib/download";
import type { BBox } from "@/lib/types";
import { centerWindow, clipPixelWindow, scaleSamples, windowAffine, type UpscaleNormalize } from "@/lib/upscale";
import { crsOf } from "@/lib/server/cog";

export type AlignedRaster = {
  planar: Float32Array;
  width: number;
  height: number;
  channels: number;
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
  epsg: number;
};

const USER_AGENT = "Nadir/1.0";

export async function readAligned(
  files: { href: string; samples: number[] }[],
  bbox: BBox | null,
  maxEdge: number,
  normalize: UpscaleNormalize,
  signal?: AbortSignal,
): Promise<AlignedRaster | null> {
  const first = files[0];
  if (!first || !isAllowedDownloadUrl(first.href)) return null;
  const timeout = AbortSignal.timeout(25_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const reference = await openImage(first.href, combined);
  const crs = crsOf(reference);
  const extent = reference.getBoundingBox();
  const imageWidth = reference.getWidth();
  const imageHeight = reference.getHeight();
  if (!crs || extent.length < 4 || imageWidth < 2 || imageHeight < 2) return null;
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const frame = bbox ? windowFromBBox(reference, crs.forward, bbox, maxEdge) : centerWindow(imageWidth, imageHeight, maxEdge);
  if (frame.width < 2 || frame.height < 2) return null;
  const affine = windowAffine(minX, minY, maxX, maxY, imageWidth, imageHeight, frame.left, frame.top);
  const west = affine.originX;
  const north = affine.originY;
  const east = west + frame.width * affine.pixelX;
  const south = north - frame.height * affine.pixelY;
  const opened = new Map<string, GeoTIFFImage>([[first.href, reference]]);
  const bands: Float32Array[] = [];
  for (const file of files) {
    if (!isAllowedDownloadUrl(file.href)) return null;
    const image = opened.get(file.href) ?? (await openImage(file.href, combined));
    opened.set(file.href, image);
    for (const sample of file.samples) {
      const band = await readSample(image, west, south, east, north, frame.width, frame.height, sample);
      if (!band) return null;
      bands.push(band);
    }
  }
  if (bands.length === 0 || bands.some((band) => band.length !== frame.width * frame.height)) return null;
  scaleSamples(bands, normalize);
  const planar = new Float32Array(bands.length * frame.width * frame.height);
  bands.forEach((band, channel) => planar.set(band, channel * band.length));
  return {
    planar,
    width: frame.width,
    height: frame.height,
    channels: bands.length,
    originX: affine.originX,
    originY: affine.originY,
    pixelX: affine.pixelX,
    pixelY: affine.pixelY,
    epsg: crs.epsg,
  };
}

function windowFromBBox(
  image: GeoTIFFImage,
  forward: (lngLat: number[]) => number[],
  bbox: BBox,
  maxEdge: number,
) {
  const extent = image.getBoundingBox() as [number, number, number, number];
  const [minX, minY, maxX, maxY] = extent;
  const width = image.getWidth();
  const height = image.getHeight();
  const [west, south, east, north] = bbox;
  const corners = [forward([west, south]), forward([east, south]), forward([east, north]), forward([west, north])];
  const pixelX = (x: number) => ((x - minX) / (maxX - minX)) * width;
  const pixelY = (y: number) => ((maxY - y) / (maxY - minY)) * height;
  const xs = corners.map((corner) => pixelX(corner[0] ?? 0));
  const ys = corners.map((corner) => pixelY(corner[1] ?? 0));
  return clipPixelWindow(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), width, height, maxEdge);
}

async function openImage(href: string, signal: AbortSignal): Promise<GeoTIFFImage> {
  const tiff = await fromUrl(href, { headers: { "User-Agent": USER_AGENT }, allowFullFile: false }, signal);
  return tiff.getImage(0);
}

async function readSample(
  image: GeoTIFFImage,
  west: number,
  south: number,
  east: number,
  north: number,
  outWidth: number,
  outHeight: number,
  sample: number,
): Promise<Float32Array | null> {
  const extent = image.getBoundingBox();
  if (extent.length < 4) return null;
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const width = image.getWidth();
  const height = image.getHeight();
  if (width < 2 || height < 2 || maxX === minX || maxY === minY) return null;
  const pixelX = (x: number) => ((x - minX) / (maxX - minX)) * width;
  const pixelY = (y: number) => ((maxY - y) / (maxY - minY)) * height;
  const left = clamp(Math.floor(Math.min(pixelX(west), pixelX(east))), 0, width - 1);
  const right = clamp(Math.ceil(Math.max(pixelX(west), pixelX(east))), left + 1, width);
  const top = clamp(Math.floor(Math.min(pixelY(north), pixelY(south))), 0, height - 1);
  const bottom = clamp(Math.ceil(Math.max(pixelY(north), pixelY(south))), top + 1, height);
  const raster = await image.readRasters({
    window: [left, top, right, bottom],
    width: outWidth,
    height: outHeight,
    samples: [sample],
    fillValue: 0,
    resampleMethod: "nearest",
  });
  const band = raster[0];
  if (!band) return null;
  const out = new Float32Array(outWidth * outHeight);
  for (let index = 0; index < out.length; index += 1) out[index] = Number(band[index] ?? 0);
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
