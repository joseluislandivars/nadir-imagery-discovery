import "server-only";

import { CLIP_MAX_EDGE, clipWindowFits } from "@/lib/clip-plan";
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
  if (!clipWindowFits(2, 2, names.length)) throw new AreaError("That download is not available.");
  const feature = await sceneFeature("hls", item, signal);
  const unsigned = names.map((name) => {
    const href = matchAsset(feature?.assets, name)?.href;
    if (!href) throw new AreaError("That download is not available.");
    return href;
  });
  const signed = await signPlanetaryComputerMany(unsigned, signal);
  const spec = part === "fmask" ? FMASK : part === "thermal" ? THERMAL : REFLECTANCE;
  let grid: Grid | null = null;
  let samples: Int16Array | Uint8Array | Uint16Array | Float32Array | null = null;
  for (let index = 0; index < names.length; index += 1) {
    const read = await readBand(signed[index]!, unsigned[index]!, bbox, spec, grid, signal);
    if (!grid || !samples) {
      grid = read.grid;
      if (!clipWindowFits(grid.width, grid.height, names.length)) throw new AreaError("That download is not available.");
      samples = allocSamples(grid.width * grid.height * names.length, spec.kind);
    }
    copyBand(samples, read.values, index, names.length);
  }
  if (!grid || !samples) throw new AreaError("That download is not available.");
  const bands: BandSpec[] = names.map((name) => ({
    description: name,
    color: part === "stack" ? hlsColor(name) : "Undefined",
    scale: spec.scale,
    offset: spec.offset,
  }));
  const bytes = writeGeoTiff({
    samples,
    width: grid.width,
    height: grid.height,
    channels: names.length,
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
    if (full.width > CLIP_MAX_EDGE || full.height > CLIP_MAX_EDGE || !clipWindowFits(target.width, target.height, 1)) {
      throw new AreaError("That download is not available.");
    }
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
  const nativeWidth = frame.right - frame.left;
  const nativeHeight = frame.bottom - frame.top;
  const target = grid ?? gridFromFrame(frame);
  if (nativeWidth > CLIP_MAX_EDGE || nativeHeight > CLIP_MAX_EDGE || !clipWindowFits(target.width, target.height, 1)) {
    throw new AreaError("That download is not available.");
  }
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

function allocSamples(count: number, kind: SampleKind): Int16Array | Uint16Array | Float32Array | Uint8Array {
  if (kind === "int16") return new Int16Array(count);
  if (kind === "uint16") return new Uint16Array(count);
  if (kind === "float32") return new Float32Array(count);
  return new Uint8Array(count);
}

function copyBand(target: Int16Array | Uint16Array | Float32Array | Uint8Array, values: ArrayLike<number>, channel: number, channels: number) {
  for (let pixel = 0; pixel < values.length; pixel += 1) target[pixel * channels + channel] = values[pixel] ?? 0;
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
