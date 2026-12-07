import "server-only";

import { fromUrl, type GeoTIFFImage } from "geotiff";
import proj4 from "proj4";
import { isAllowedDownloadUrl } from "@/lib/download";
import { sclSampleSize } from "@/lib/scl-cloud";
import type { BBox } from "@/lib/types";

export type CogSample = {
  values: Float64Array;
  lngs: Float64Array;
  lats: Float64Array;
};

const cache = new Map<string, { at: number; value: CogSample | null }>();
let running = 0;
const waiters: Array<() => void> = [];

export async function sampleCog(href: string, bbox: BBox, signal?: AbortSignal): Promise<CogSample | null> {
  if (!isAllowedDownloadUrl(href)) return null;
  const key = `${new URL(href).origin}${new URL(href).pathname}|${bbox.map((value) => value.toFixed(3)).join(",")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  await acquire();
  try {
    const value = await readWindow(href, bbox, signal);
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 80) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) cache.delete(oldest[0]);
    }
    return value;
  } catch {
    cache.set(key, { at: Date.now(), value: null });
    return null;
  } finally {
    release();
  }
}

async function readWindow(href: string, bbox: BBox, signal?: AbortSignal): Promise<CogSample | null> {
  const timeout = AbortSignal.timeout(12_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const tiff = await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, combined);
  const count = await tiff.getImageCount();
  let index = count - 1;
  let image = await tiff.getImage(index);
  while (image.getWidth() < 32 && index > 0) {
    index -= 1;
    image = await tiff.getImage(index);
  }
  const transform = crsOf(image);
  if (!transform) return null;
  const [west, south, east, north] = bbox;
  const corners = [
    transform.forward([west, south]),
    transform.forward([east, south]),
    transform.forward([east, north]),
    transform.forward([west, north]),
  ];
  const extent = image.getBoundingBox();
  const width = image.getWidth();
  const height = image.getHeight();
  if (width < 2 || height < 2 || extent.length < 4) return null;
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const pixelX = (x: number) => ((x - minX) / (maxX - minX)) * width;
  const pixelY = (y: number) => ((maxY - y) / (maxY - minY)) * height;
  const xs = corners.map((corner) => pixelX(corner[0]));
  const ys = corners.map((corner) => pixelY(corner[1]));
  const left = clamp(Math.floor(Math.min(...xs)), 0, width - 1);
  const right = clamp(Math.ceil(Math.max(...xs)), left + 1, width);
  const top = clamp(Math.floor(Math.min(...ys)), 0, height - 1);
  const bottom = clamp(Math.ceil(Math.max(...ys)), top + 1, height);
  const samplesX = clamp(Math.ceil((right - left) / 8), 8, 48);
  const samplesY = clamp(Math.ceil((bottom - top) / 8), 8, 48);
  const raster = await image.readRasters({
    window: [left, top, right, bottom],
    width: samplesX,
    height: samplesY,
    samples: [0],
    fillValue: 0,
  });
  const band = raster[0];
  if (!band) return null;
  const values = new Float64Array(samplesX * samplesY);
  const lngs = new Float64Array(samplesX * samplesY);
  const lats = new Float64Array(samplesX * samplesY);
  const x0 = minX + (left / width) * (maxX - minX);
  const x1 = minX + (right / width) * (maxX - minX);
  const yNorth = maxY - (top / height) * (maxY - minY);
  const ySouth = maxY - (bottom / height) * (maxY - minY);
  for (let row = 0; row < samplesY; row += 1) {
    for (let column = 0; column < samplesX; column += 1) {
      const index = row * samplesX + column;
      values[index] = Number(band[index] ?? 0);
      const x = x0 + ((column + 0.5) / samplesX) * (x1 - x0);
      const y = yNorth - ((row + 0.5) / samplesY) * (yNorth - ySouth);
      const [lng, lat] = transform.inverse([x, y]);
      lngs[index] = lng;
      lats[index] = lat;
    }
  }
  return { values, lngs, lats };
}

/** Full-resolution window. Pixel centers are returned so the caller can test the polygon with all_touched false. */
export async function readNativeWindow(href: string, bbox: BBox, signal?: AbortSignal): Promise<CogSample | null> {
  if (!isAllowedDownloadUrl(href)) return null;
  await acquire();
  try {
    return await readFullWindow(href, bbox, signal);
  } catch {
    return null;
  } finally {
    release();
  }
}

async function readFullWindow(href: string, bbox: BBox, signal?: AbortSignal): Promise<CogSample | null> {
  const timeout = AbortSignal.timeout(8_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const tiff = await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, combined);
  const image = await tiff.getImage(0);
  const transform = crsOf(image);
  if (!transform) return null;
  const [west, south, east, north] = bbox;
  const corners = [
    transform.forward([west, south]),
    transform.forward([east, south]),
    transform.forward([east, north]),
    transform.forward([west, north]),
  ];
  const extent = image.getBoundingBox();
  const width = image.getWidth();
  const height = image.getHeight();
  if (width < 2 || height < 2 || extent.length < 4) return null;
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const pixelX = (x: number) => ((x - minX) / (maxX - minX)) * width;
  const pixelY = (y: number) => ((maxY - y) / (maxY - minY)) * height;
  const xs = corners.map((corner) => pixelX(corner[0]));
  const ys = corners.map((corner) => pixelY(corner[1]));
  const left = clamp(Math.floor(Math.min(...xs)), 0, width - 1);
  const right = clamp(Math.ceil(Math.max(...xs)), left + 1, width);
  const top = clamp(Math.floor(Math.min(...ys)), 0, height - 1);
  const bottom = clamp(Math.ceil(Math.max(...ys)), top + 1, height);
  const windowWidth = right - left;
  const windowHeight = bottom - top;
  const sample = sclSampleSize(windowWidth, windowHeight);
  if (!sample) return null;
  const raster = await image.readRasters({
    window: [left, top, right, bottom],
    width: sample.width,
    height: sample.height,
    resampleMethod: "nearest",
    samples: [0],
    fillValue: 0,
  });
  const band = raster[0];
  if (!band) return null;
  const values = new Float64Array(sample.width * sample.height);
  const lngs = new Float64Array(sample.width * sample.height);
  const lats = new Float64Array(sample.width * sample.height);
  for (let row = 0; row < sample.height; row += 1) {
    for (let column = 0; column < sample.width; column += 1) {
      const index = row * sample.width + column;
      values[index] = Number(band[index] ?? 0);
      const x = minX + ((left + (column + 0.5) * (windowWidth / sample.width)) / width) * (maxX - minX);
      const y = maxY - ((top + (row + 0.5) * (windowHeight / sample.height)) / height) * (maxY - minY);
      const [lng, lat] = transform.inverse([x, y]);
      lngs[index] = lng;
      lats[index] = lat;
    }
  }
  return { values, lngs, lats };
}

export function crsOf(image: GeoTIFFImage): { epsg: number; forward: (lngLat: number[]) => number[]; inverse: (xy: number[]) => number[] } | null {
  const keys = image.getGeoKeys() ?? {};
  const projected = Number(keys.ProjectedCSTypeGeoKey ?? 0);
  const geographic = Number(keys.GeographicTypeGeoKey ?? 0);
  if (projected === 4326 || (projected === 0 && (geographic === 4326 || geographic === 0))) {
    return { epsg: 4326, forward: (lngLat) => lngLat, inverse: (xy) => xy };
  }
  const zone = utmZone(projected);
  if (!zone) return null;
  const code = `EPSG:${projected}`;
  const south = zone.hemisphere === "S" ? " +south" : "";
  proj4.defs(code, `+proj=utm +zone=${zone.zone} +datum=WGS84 +units=m +no_defs${south}`);
  return { epsg: projected, forward: proj4("EPSG:4326", code).forward, inverse: proj4(code, "EPSG:4326").forward };
}

function utmZone(epsg: number): { zone: number; hemisphere: "N" | "S" } | null {
  if (epsg >= 32601 && epsg <= 32660) return { zone: epsg - 32600, hemisphere: "N" };
  if (epsg >= 32701 && epsg <= 32760) return { zone: epsg - 32700, hemisphere: "S" };
  if (epsg >= 26901 && epsg <= 26960) return { zone: epsg - 26900, hemisphere: "N" };
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function acquire(): Promise<void> {
  if (running < 8) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waiters.push(() => {
      running += 1;
      resolve();
    });
  });
}

function release() {
  running = Math.max(0, running - 1);
  waiters.shift()?.();
}
