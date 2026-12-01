import "server-only";

import { AreaError } from "@/lib/geo";
import type { BandSpec, SampleKind } from "@/lib/geotiff-write";
import { writeGeoTiff } from "@/lib/geotiff-write";
import { hlsColor, hlsFilename, hlsKind, hlsStackBands, HLS_THERMAL, matchAsset, type HlsExtras } from "@/lib/hls";
import { typedSamples } from "@/lib/samples";
import { frameOf, openCog, type CogFrame } from "@/lib/server/clip-cog";
import { crsOf } from "@/lib/server/cog";
import { signPlanetaryComputer, signPlanetaryComputerMany } from "@/lib/server/runtime";
import { sceneFeature } from "@/lib/server/search";
import type { BBox } from "@/lib/types";
import type { GeoTIFFImage } from "geotiff";

const REFLECTANCE = { scale: 0.0001, offset: 0, nodata: -9999, kind: "int16" as const };
const THERMAL = { scale: 0.01, offset: 0, nodata: -9999, kind: "int16" as const };
const FMASK = { scale: 1, offset: 0, nodata: 255, kind: "uint8" as const };

type BandSpecNumbers = { scale: number; offset: number; nodata: number; kind: SampleKind };
type Grid = { width: number; height: number; originX: number; originY: number; pixelX: number; pixelY: number; epsg: number };

export async function renderHls(
  item: string,
  bbox: BBox | null,
  extras: HlsExtras,
  part: "stack" | "fmask" | "thermal",
  signal?: AbortSignal,
): Promise<{ bytes: Buffer; filename: string }> {
  const kind = hlsKind(item);
  const names = part === "fmask" ? ["Fmask"] : part === "thermal" ? (kind === "L30" ? [...HLS_THERMAL] : []) : hlsStackBands(kind, extras);
  if (names.length === 0) throw new AreaError("That download is not available.");
  const feature = await sceneFeature("hls", item, signal);
  const unsigned = names.map((name) => {
    const href = matchAsset(feature?.assets, name)?.href;
    if (!href) throw new AreaError("That download is not available.");
    return href;
  });
  const signed = await signPlanetaryComputerMany(unsigned, signal);
  const spec = part === "fmask" ? FMASK : part === "thermal" ? THERMAL : REFLECTANCE;
  const planes: ArrayLike<number>[] = [];
  let grid: Grid | null = null;
  for (let index = 0; index < names.length; index += 1) {
    const read = await readBand(signed[index]!, unsigned[index]!, bbox, spec, grid, signal);
    grid = read.grid;
    planes.push(read.values);
  }
  if (!grid) throw new AreaError("That download is not available.");
  const limit = bbox ? 4096 : 8192;
  if (grid.width < 2 || grid.height < 2 || grid.width > limit || grid.height > limit) throw new AreaError("That download is not available.");
  const bands: BandSpec[] = names.map((name) => ({
    description: name,
    color: part === "stack" ? hlsColor(name) : "Undefined",
    scale: spec.scale,
    offset: spec.offset,
  }));
  const bytes = writeGeoTiff({
    samples: interleave(planes, grid.width, grid.height, spec.kind),
    width: grid.width,
    height: grid.height,
    channels: planes.length,
    kind: spec.kind,
    originX: grid.originX,
    originY: grid.originY,
    pixelX: grid.pixelX,
    pixelY: grid.pixelY,
    epsg: grid.epsg,
    nodata: spec.nodata,
    bands,
  });
  return { bytes: Buffer.from(bytes), filename: hlsFilename(item, names, bbox != null) };
}

async function readBand(
  href: string,
  unsigned: string,
  bbox: BBox | null,
  spec: BandSpecNumbers,
  grid: Grid | null,
  signal?: AbortSignal,
): Promise<{ values: ArrayLike<number>; grid: Grid }> {
  let current = href;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const image = await openCog(current, signal);
      return await readImage(image, bbox, spec, grid);
    } catch (error) {
      if (error instanceof AreaError) throw error;
      if (attempt === 0) current = await signPlanetaryComputer(unsigned, signal);
      else await delay(500 * 2 ** attempt, signal);
    }
  }
  throw new AreaError("That download is not available.");
}

async function readImage(image: GeoTIFFImage, bbox: BBox | null, spec: BandSpecNumbers, grid: Grid | null): Promise<{ values: ArrayLike<number>; grid: Grid }> {
  const format = image.getSampleFormat(0);
  const bits = image.getBitsPerSample(0);
  if (!bbox) {
    const full = gridFromImage(image);
    const target = grid ?? full;
    const raster = await image.readRasters({
      window: [0, 0, full.width, full.height],
      width: target.width,
      height: target.height,
      resampleMethod: "nearest",
      samples: [0],
      interleave: false,
      fillValue: spec.nodata,
    });
    return { values: decode(raster, target, format, bits, spec.kind), grid: target };
  }
  const frame = frameOf(image, bbox);
  const target = grid ?? gridFromFrame(frame);
  const raster = await image.readRasters({
    window: [frame.left, frame.top, frame.right, frame.bottom],
    width: target.width,
    height: target.height,
    resampleMethod: "nearest",
    samples: [0],
    interleave: false,
    fillValue: spec.nodata,
  });
  return { values: decode(raster, target, format, bits, spec.kind), grid: target };
}

function decode(raster: Awaited<ReturnType<GeoTIFFImage["readRasters"]>>, grid: Grid, format: number, bits: number, kind: SampleKind): ArrayLike<number> {
  const values = Array.isArray(raster) ? raster[0] : raster;
  if (!values || values.length !== grid.width * grid.height) throw new AreaError("That download is not available.");
  return typedSamples(values, format, bits, kind);
}

function gridFromImage(image: GeoTIFFImage): Grid {
  const crs = crsOf(image);
  const extent = image.getBoundingBox();
  const width = image.getWidth();
  const height = image.getHeight();
  if (!crs || extent.length < 4 || width < 2 || height < 2) throw new AreaError("That download is not available.");
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  return { width, height, originX: minX, originY: maxY, pixelX: (maxX - minX) / width, pixelY: (maxY - minY) / height, epsg: crs.epsg };
}

function gridFromFrame(frame: CogFrame): Grid {
  return {
    width: frame.right - frame.left,
    height: frame.bottom - frame.top,
    originX: frame.originX,
    originY: frame.originY,
    pixelX: frame.scaleX,
    pixelY: frame.scaleY,
    epsg: frame.epsg,
  };
}

function interleave(planes: ArrayLike<number>[], width: number, height: number, kind: SampleKind): ArrayLike<number> {
  const channels = planes.length;
  const count = width * height * channels;
  const out = kind === "int16" ? new Int16Array(count) : kind === "uint16" ? new Uint16Array(count) : kind === "float32" ? new Float32Array(count) : new Uint8Array(count);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    for (let channel = 0; channel < channels; channel += 1) out[pixel * channels + channel] = planes[channel]?.[pixel] ?? 0;
  }
  return out;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new AreaError("That download is not available."));
      },
      { once: true },
    );
  });
}

void typedSamples;
void crsOf;
