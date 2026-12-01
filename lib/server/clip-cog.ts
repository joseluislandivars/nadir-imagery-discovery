import "server-only";

import { fromUrl } from "geotiff";
import { writeArrayBuffer } from "geotiff";
import { AreaError } from "@/lib/geo";
import { isAllowedDownloadUrl } from "@/lib/download";
import type { BBox } from "@/lib/types";
import { crsOf } from "@/lib/server/cog";

const MAX_EDGE = 4096;

/** Read the COG window covering `bbox` at the file's own resolution and CRS. */
export async function clipCog(href: string, bbox: BBox, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (!isAllowedDownloadUrl(href)) throw new AreaError("That download is not available.");
  const timeout = AbortSignal.timeout(25_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const tiff = await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, combined);
  const image = await tiff.getImage(0);
  const crs = crsOf(image);
  const extent = image.getBoundingBox();
  const width = image.getWidth();
  const height = image.getHeight();
  if (!crs || extent.length < 4 || width < 2 || height < 2) throw new AreaError("That download is not available.");
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const [west, south, east, north] = bbox;
  const corners = [crs.forward([west, south]), crs.forward([east, south]), crs.forward([east, north]), crs.forward([west, north])];
  const pixelX = (x: number) => ((x - minX) / (maxX - minX)) * width;
  const pixelY = (y: number) => ((maxY - y) / (maxY - minY)) * height;
  const xs = corners.map((corner) => pixelX(corner[0] ?? 0));
  const ys = corners.map((corner) => pixelY(corner[1] ?? 0));
  const left = clamp(Math.floor(Math.min(...xs)), 0, width - 1);
  const right = clamp(Math.ceil(Math.max(...xs)), left + 1, width);
  const top = clamp(Math.floor(Math.min(...ys)), 0, height - 1);
  const bottom = clamp(Math.ceil(Math.max(...ys)), top + 1, height);
  const windowWidth = right - left;
  const windowHeight = bottom - top;
  if (windowWidth < 2 || windowHeight < 2 || windowWidth > MAX_EDGE || windowHeight > MAX_EDGE) {
    throw new AreaError("That download is not available.");
  }
  const samples = Math.max(1, image.getSamplesPerPixel());
  const raster = await image.readRasters({
    window: [left, top, right, bottom],
    samples: Array.from({ length: samples }, (_, index) => index),
    interleave: true,
    fillValue: 0,
  });
  const values = raster instanceof Array ? null : raster;
  if (!values || values.length !== windowWidth * windowHeight * samples) throw new AreaError("That download is not available.");
  const scaleX = (maxX - minX) / width;
  const scaleY = (maxY - minY) / height;
  const geographic = crs.epsg === 4326;
  return writeArrayBuffer(values, {
    width: windowWidth,
    height: windowHeight,
    PhotometricInterpretation: samples === 3 ? 2 : 1,
    ExtraSamples: samples > 3 ? Array.from({ length: samples - 1 }, () => 0) : [],
    ModelPixelScale: [scaleX, scaleY, 0],
    ModelTiepoint: [0, 0, 0, minX + left * scaleX, maxY - top * scaleY, 0],
    GTRasterTypeGeoKey: 1,
    ...(geographic
      ? { GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2 }
      : { ProjectedCSTypeGeoKey: crs.epsg, GTModelTypeGeoKey: 1 }),
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
