import "server-only";

import type { GeoTIFFImage } from "geotiff";
import { clipWindowFits } from "@/lib/clip-plan";
import { AreaError } from "@/lib/geo";
import { NDVI_ENABLED, ndviColor, ndviSpec, ndviValue, reflectance, supportsNdvi, xyzBounds, type NdviSpec } from "@/lib/ndvi";
import { buildNdviTiff } from "@/lib/ndvi-tiff";
import { rgbaPng } from "@/lib/png";
import { crsOf } from "@/lib/server/cog";
import { frameOf, openCog, type CogFrame } from "@/lib/server/clip-cog";
import { signedAsset } from "@/lib/server/search";
import type { BBox } from "@/lib/types";

const TILE = 256;

const opened = new Map<string, { at: number; image: GeoTIFFImage }>();

export async function renderNdviTile(source: string, item: string, z: number, x: number, y: number, signal?: AbortSignal): Promise<Buffer> {
  if (!NDVI_ENABLED) throw new AreaError("That download is not available.");
  const spec = ndviSpec(source, item);
  if (!spec || !supportsNdvi(source)) throw new AreaError("That download is not available.");
  const bounds = xyzBounds(z, x, y);
  const [redImage, nirImage] = await openPair(source, item, spec, signal);
  if (!overlaps(redImage, bounds)) return rgbaPng(1, 1, new Uint8Array(4));
  const frame = frameOf(redImage, bounds);
  const red = await windowValues(redImage, frame, TILE, TILE, spec.nodata);
  const nir = await windowValues(nirImage, frame, TILE, TILE, spec.nodata);
  const rgba = new Uint8Array(TILE * TILE * 4);
  for (let index = 0; index < TILE * TILE; index += 1) {
    const color = ndviColor(ndviValue(reflectance(red[index] ?? spec.nodata, spec), reflectance(nir[index] ?? spec.nodata, spec)));
    rgba.set(color, index * 4);
  }
  return rgbaPng(TILE, TILE, rgba);
}

export async function renderNdviDownload(source: string, item: string, bbox: BBox | null, signal?: AbortSignal): Promise<Uint8Array> {
  if (!NDVI_ENABLED) throw new AreaError("That download is not available.");
  const spec = ndviSpec(source, item);
  if (!spec || !supportsNdvi(source)) throw new AreaError("That download is not available.");
  const [redImage, nirImage] = await openPair(source, item, spec, signal);
  const frame = bbox ? frameOf(redImage, bbox) : fullFrame(redImage);
  const width = frame.right - frame.left;
  const height = frame.bottom - frame.top;
  if (!clipWindowFits(width, height, 2)) throw new AreaError("That download is not available.");
  const samples = new Float32Array(width * height);
  for (let row = 0; row < height; row += TILE) {
    const rows = Math.min(TILE, height - row);
    const strip: CogFrame = { ...frame, top: frame.top + row, bottom: frame.top + row + rows };
    const red = await windowValues(redImage, strip, width, rows, spec.nodata);
    const nir = await windowValues(nirImage, strip, width, rows, spec.nodata);
    for (let index = 0; index < width * rows; index += 1) {
      const value = ndviValue(reflectance(red[index] ?? spec.nodata, spec), reflectance(nir[index] ?? spec.nodata, spec));
      samples[row * width + index] = value ?? Number.NaN;
    }
  }
  return buildNdviTiff(samples, {
    width,
    height,
    originX: frame.originX,
    originY: frame.originY,
    pixelX: frame.scaleX,
    pixelY: frame.scaleY,
    epsg: frame.epsg,
  });
}

async function openPair(source: string, item: string, spec: NdviSpec, signal?: AbortSignal): Promise<[GeoTIFFImage, GeoTIFFImage]> {
  const redHref = await signedAsset(source, item, spec.red, signal);
  const nirHref = await signedAsset(source, item, spec.nir, signal);
  if (!redHref || !nirHref) throw new AreaError("That download is not available.");
  return Promise.all([cachedImage(redHref, signal), cachedImage(nirHref, signal)]);
}

async function cachedImage(href: string, signal?: AbortSignal): Promise<GeoTIFFImage> {
  const cached = opened.get(href);
  if (cached && Date.now() - cached.at < 600_000) return cached.image;
  const image = await openCog(href, signal);
  opened.set(href, { at: Date.now(), image });
  if (opened.size > 24) {
    const oldest = [...opened.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) opened.delete(oldest[0]);
  }
  return image;
}

async function windowValues(image: GeoTIFFImage, frame: CogFrame, width: number, height: number, fill: number): Promise<ArrayLike<number>> {
  const raster = await image.readRasters({
    window: [frame.left, frame.top, frame.right, frame.bottom],
    width,
    height,
    resampleMethod: "bilinear",
    samples: [0],
    interleave: false,
    fillValue: fill,
  });
  const values = Array.isArray(raster) ? raster[0] : raster;
  if (!values || values.length !== width * height) throw new AreaError("That download is not available.");
  return values;
}

function fullFrame(image: GeoTIFFImage): CogFrame {
  let extent: number[];
  try {
    extent = image.getBoundingBox();
  } catch {
    throw new AreaError("That download is not available.");
  }
  const crs = crsOf(image);
  const width = image.getWidth();
  const height = image.getHeight();
  if (!crs || extent.length < 4 || width < 2 || height < 2) throw new AreaError("That download is not available.");
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  return {
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    originX: minX,
    originY: maxY,
    scaleX: (maxX - minX) / width,
    scaleY: (maxY - minY) / height,
    epsg: crs.epsg,
  };
}

function overlaps(image: GeoTIFFImage, bbox: BBox): boolean {
  let extent: number[];
  try {
    extent = image.getBoundingBox();
  } catch {
    return true;
  }
  const crs = crsOf(image);
  if (!crs || extent.length < 4) return true;
  const corners = [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[1]],
    [bbox[2], bbox[3]],
    [bbox[0], bbox[3]],
  ];
  const projected = corners.map((corner) => crs.forward(corner));
  const xs = projected.map((point) => point[0] ?? 0);
  const ys = projected.map((point) => point[1] ?? 0);
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  return Math.max(...xs) >= minX && Math.min(...xs) <= maxX && Math.max(...ys) >= minY && Math.min(...ys) <= maxY;
}
