import "server-only";

import { fromUrl, type GeoTIFFImage } from "geotiff";
import { writeGeoTiff, ensureGdalTags, type BandSpec, type SampleKind } from "@/lib/geotiff-write";
import { AreaError } from "@/lib/geo";
import { isAllowedDownloadUrl } from "@/lib/download";
import type { BBox } from "@/lib/types";
import { crsOf } from "@/lib/server/cog";

const MAX_EDGE = 4096;

export class NoAffineError extends Error {
  constructor() {
    super("no affine");
    this.name = "NoAffineError";
  }
}

export type CogFrame = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  originX: number;
  originY: number;
  scaleX: number;
  scaleY: number;
  epsg: number;
};

/** Read the COG window covering `bbox` at the file's own resolution and CRS. */
export async function clipCog(href: string, bbox: BBox, signal?: AbortSignal, bands?: BandSpec[]): Promise<ArrayBuffer> {
  if (!isAllowedDownloadUrl(href)) throw new AreaError("That download is not available.");
  ensureGdalTags();
  const image = await openCog(href, signal);
  const frame = frameOf(image, bbox);
  const windowWidth = frame.right - frame.left;
  const windowHeight = frame.bottom - frame.top;
  if (windowWidth < 2 || windowHeight < 2 || windowWidth > MAX_EDGE || windowHeight > MAX_EDGE) {
    throw new AreaError("That download is not available.");
  }
  const samples = Math.max(1, image.getSamplesPerPixel());
  const raster = await image.readRasters({
    window: [frame.left, frame.top, frame.right, frame.bottom],
    samples: Array.from({ length: samples }, (_, index) => index),
    interleave: true,
    fillValue: 0,
  });
  const values = raster instanceof Array ? null : raster;
  if (!values || values.length !== windowWidth * windowHeight * samples) throw new AreaError("That download is not available.");
  const facts = await gdalFacts(image);
  return writeGeoTiff({
    samples: values,
    width: windowWidth,
    height: windowHeight,
    channels: samples,
    kind: kindOf(image, values),
    originX: frame.originX,
    originY: frame.originY,
    pixelX: frame.scaleX,
    pixelY: frame.scaleY,
    epsg: frame.epsg,
    nodata: facts.nodata,
    gdalMetadata: facts.metadata,
    bands: facts.metadata ? undefined : bands,
    description: bands?.map((band) => band.description).join(","),
  });
}

export async function openCog(href: string, signal?: AbortSignal): Promise<GeoTIFFImage> {
  ensureGdalTags();
  const timeout = AbortSignal.timeout(25_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const tiff = await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, combined);
  return tiff.getImage(0);
}

export function frameOf(image: GeoTIFFImage, bbox: BBox): CogFrame {
  let extent: number[];
  try {
    extent = image.getBoundingBox();
  } catch {
    throw new NoAffineError();
  }
  const crs = crsOf(image);
  const width = image.getWidth();
  const height = image.getHeight();
  if (!crs || extent.length < 4 || width < 2 || height < 2) throw new NoAffineError();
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
  const scaleX = (maxX - minX) / width;
  const scaleY = (maxY - minY) / height;
  return {
    left,
    top,
    right,
    bottom,
    originX: minX + left * scaleX,
    originY: maxY - top * scaleY,
    scaleX,
    scaleY,
    epsg: crs.epsg,
  };
}

export async function gdalFacts(image: GeoTIFFImage): Promise<{ nodata: number | "nan" | undefined; metadata: string | null; scale?: number; offset?: number }> {
  const nodataValue = image.getGDALNoData();
  const nodata = nodataValue == null ? undefined : Number.isFinite(nodataValue) ? nodataValue : "nan";
  let metadata: string | null = null;
  if (image.fileDirectory.hasTag("GDAL_METADATA")) {
    metadata = String(await image.fileDirectory.loadValue("GDAL_METADATA")).replace(/\0+$/, "") || null;
  }
  const parsed = metadata ? await image.getGDALMetadata(0) : null;
  const scale = numeric(parsed?.SCALE);
  const offset = numeric(parsed?.OFFSET);
  return { nodata, metadata, ...(scale != null ? { scale } : {}), ...(offset != null ? { offset } : {}) };
}

export function kindOf(image: GeoTIFFImage, values: ArrayLike<number>): SampleKind {
  if (values instanceof Int16Array) return "int16";
  if (values instanceof Uint16Array) return "uint16";
  if (values instanceof Uint8Array) return "uint8";
  if (values instanceof Float32Array || values instanceof Float64Array) return "float32";
  const format = image.getSampleFormat(0);
  const bits = image.getBitsPerSample(0);
  if (format === 3) return "float32";
  if (format === 2) return "int16";
  if (bits <= 8) return "uint8";
  return "uint16";
}

function numeric(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
