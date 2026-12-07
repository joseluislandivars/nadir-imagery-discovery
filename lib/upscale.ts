import { VISUAL_NOTE } from "@/lib/visual";

export const UPSCALE_SCALE = 4;
export const UPSCALE_TILE = 128;
export const UPSCALE_OVERLAP = 16;
/** Source pixels on a side. 192 keeps the run to four model tiles on CPU. */
export const UPSCALE_MAX_EDGE = 192;
/** Source pixels of context around an AOI so the model is not sampled on a hard edge. */
export const UPSCALE_PAD = 16;
/** One model run at a time, with a short wait list. Further requests are turned away. */
export const UPSCALE_MAX_RUNNING = 1;
export const UPSCALE_MAX_WAITING = 2;

export function upscaleQueueAccepts(running: number, waiting: number): boolean {
  return running < UPSCALE_MAX_RUNNING || waiting < UPSCALE_MAX_WAITING;
}
export const UPSCALE_SOURCE_IDS = new Set(["sentinel-2", "hls", "landsat"]);
/** SEN2SR input order is B2, B3, B4, B5, B6, B7, B8, B8A, B11, B12. Output is B4, B3, B2, B8, then the rest. */
export const SEN2_OUTPUT_INDEX = [2, 1, 0, 6, 3, 4, 5, 7, 8, 9] as const;

/** True when an area would be wider than the upscale window on either side. */
export function aoiExceedsUpscale(bbox: [number, number, number, number] | null, resolutionMeters: number | null, maxEdge = UPSCALE_MAX_EDGE): boolean {
  if (!bbox || !resolutionMeters || resolutionMeters <= 0) return false;
  const lat = Math.min(Math.abs((bbox[1] + bbox[3]) / 2), 75);
  const cos = Math.cos((lat * Math.PI) / 180);
  const width = (Math.abs(bbox[2] - bbox[0]) * 111_320 * cos) / resolutionMeters;
  const height = (Math.abs(bbox[3] - bbox[1]) * 111_320) / resolutionMeters;
  return width > maxEdge || height > maxEdge;
}

export type UpscaleNormalize = "unit" | "landsat" | "byte";

export type UpscaleModel = {
  id: "sen2sr" | "satlas";
  name: string;
  version: string;
  creditUrl: string;
  bands: readonly string[];
  normalize: UpscaleNormalize;
};

export type Affine = {
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
};

export type PixelWindow = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const SEN2SR: UpscaleModel = {
  id: "sen2sr",
  name: "SEN2SR",
  version: "SEN2SRLite",
  creditUrl: "https://github.com/ESAOpenSR/SEN2SR",
  bands: ["B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B11", "B12"],
  normalize: "unit",
};

const SATLAS: UpscaleModel = {
  id: "satlas",
  name: "Satlas Super-Resolution",
  version: "esrgan_1S2",
  creditUrl: "https://github.com/allenai/satlas-super-resolution",
  bands: ["red", "green", "blue"],
  normalize: "unit",
};

/** Sentinel-2 order expected by SEN2SRLite: B02 through B12, including red edge and SWIR. */
export const SEN2_UPSCALE_ASSETS = ["blue", "green", "red", "rededge1", "rededge2", "rededge3", "nir", "nir08", "swir16", "swir22"] as const;
export const HLS_UPSCALE_ASSETS = ["B04", "B03", "B02"] as const;
export const LANDSAT_UPSCALE_ASSETS = ["red", "green", "blue"] as const;

export function upscaleModelFor(sourceId: string): UpscaleModel | null {
  if (sourceId === "sentinel-2") return SEN2SR;
  if (sourceId === "hls") return SATLAS;
  if (sourceId === "landsat") return { ...SATLAS, normalize: "landsat" };
  return null;
}

export function upscaleBandNames(model: UpscaleModel): string[] {
  if (model.id === "sen2sr") return ["B4", "B3", "B2", "B8", "B5", "B6", "B7", "B8A", "B11", "B12"];
  return ["R", "G", "B"];
}

export function upscaleDescription(model: UpscaleModel, source: string, boaAddOffset = 0): string {
  const note = model.id === "satlas" ? `;${VISUAL_NOTE}` : "";
  const offset = model.id === "sen2sr" ? `;boa_add_offset=${boaAddOffset}` : "";
  return `model=${model.name};version=${model.version};scale=${UPSCALE_SCALE};source=${source};bands=${upscaleBandNames(model).join(",")}${offset}${note}`;
}

/** Sentinel-2 L2A BOA is DN * 0.0001 + BOA_ADD_OFFSET. Nodata stays 0. */
export function addBoaOffset(planar: Float32Array, offset: number): void {
  if (!offset) return;
  for (let index = 0; index < planar.length; index += 1) {
    const value = planar[index] ?? 0;
    if (value > 0) planar[index] = value + offset;
  }
}

export function reflectPadPlanar(planar: Float32Array, width: number, height: number, channels: number, pad: number): Float32Array {
  const outWidth = width + pad * 2;
  const outHeight = height + pad * 2;
  const out = new Float32Array(channels * outWidth * outHeight);
  for (let channel = 0; channel < channels; channel += 1) {
    for (let y = 0; y < outHeight; y += 1) {
      const sourceY = reflectIndex(y - pad, height);
      for (let x = 0; x < outWidth; x += 1) {
        const sourceX = reflectIndex(x - pad, width);
        out[(channel * outHeight + y) * outWidth + x] = planar[(channel * height + sourceY) * width + sourceX] ?? 0;
      }
    }
  }
  return out;
}

export function cropPlanar(
  planar: Float32Array,
  width: number,
  height: number,
  channels: number,
  margin: number,
): { planar: Float32Array; width: number; height: number } {
  const outWidth = width - margin * 2;
  const outHeight = height - margin * 2;
  if (outWidth < 1 || outHeight < 1) return { planar, width, height };
  const out = new Float32Array(channels * outWidth * outHeight);
  for (let channel = 0; channel < channels; channel += 1) {
    for (let y = 0; y < outHeight; y += 1) {
      const start = (channel * height + y + margin) * width + margin;
      out.set(planar.subarray(start, start + outWidth), (channel * outHeight + y) * outWidth);
    }
  }
  return { planar: out, width: outWidth, height: outHeight };
}

export function reorderPlanar(planar: Float32Array, width: number, height: number, order: readonly number[]): Float32Array {
  const plane = width * height;
  const out = new Float32Array(order.length * plane);
  order.forEach((source, target) => out.set(planar.subarray(source * plane, (source + 1) * plane), target * plane));
  return out;
}

/** Satlas emits a display stretch about 10× reflectance. Divide it back. */
export function invertDisplayStretch(samples: Float32Array, factor = 10): void {
  for (let index = 0; index < samples.length; index += 1) samples[index] = (samples[index] ?? 0) / factor;
}

export function upscaleCitation(model: UpscaleModel): string {
  return `${model.name} ${model.version} scale=${UPSCALE_SCALE} bands=${model.bands.join(",")}`;
}

/** Tile starts. The last tile is pulled back so the right or bottom edge is covered. */
export function tileOrigins(length: number, tile: number, overlap: number): number[] {
  if (length <= tile) return [0];
  const stride = Math.max(1, tile - overlap);
  const origins: number[] = [];
  for (let origin = 0; ; origin += stride) {
    const start = origin + tile > length ? length - tile : origin;
    if (origins.length === 0 || origins[origins.length - 1] !== start) origins.push(start);
    if (start + tile >= length) break;
    if (origins.length > length) break;
  }
  return origins;
}

export function reflectIndex(index: number, length: number): number {
  if (length <= 1) return 0;
  const period = 2 * (length - 1);
  let value = ((index % period) + period) % period;
  if (value >= length) value = period - value;
  return value;
}

/** Center a window that is larger than the model can run, and keep it inside the image. */
export function clipPixelWindow(
  left: number,
  top: number,
  right: number,
  bottom: number,
  imageWidth: number,
  imageHeight: number,
  maxEdge: number,
): PixelWindow {
  const x0 = clamp(Math.floor(Math.min(left, right)), 0, Math.max(0, imageWidth - 1));
  const y0 = clamp(Math.floor(Math.min(top, bottom)), 0, Math.max(0, imageHeight - 1));
  const x1 = clamp(Math.ceil(Math.max(left, right)), Math.min(imageWidth, x0 + 1), imageWidth);
  const y1 = clamp(Math.ceil(Math.max(top, bottom)), Math.min(imageHeight, y0 + 1), imageHeight);
  let width = Math.max(1, x1 - x0);
  let height = Math.max(1, y1 - y0);
  let nextLeft = x0;
  let nextTop = y0;
  if (width > maxEdge) {
    nextLeft += Math.floor((width - maxEdge) / 2);
    width = maxEdge;
  }
  if (height > maxEdge) {
    nextTop += Math.floor((height - maxEdge) / 2);
    height = maxEdge;
  }
  return { left: nextLeft, top: nextTop, width, height };
}

export function centerWindow(imageWidth: number, imageHeight: number, maxEdge: number): PixelWindow {
  const width = Math.max(1, Math.min(imageWidth, maxEdge));
  const height = Math.max(1, Math.min(imageHeight, maxEdge));
  return {
    left: Math.max(0, Math.floor((imageWidth - width) / 2)),
    top: Math.max(0, Math.floor((imageHeight - height) / 2)),
    width,
    height,
  };
}

export function windowAffine(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  imageWidth: number,
  imageHeight: number,
  left: number,
  top: number,
): Affine {
  const pixelX = (maxX - minX) / imageWidth;
  const pixelY = (maxY - minY) / imageHeight;
  return {
    originX: minX + left * pixelX,
    originY: maxY - top * pixelY,
    pixelX,
    pixelY,
  };
}

export function scaledAffine(affine: Affine, scale: number): Affine {
  return {
    originX: affine.originX,
    originY: affine.originY,
    pixelX: affine.pixelX / scale,
    pixelY: affine.pixelY / scale,
  };
}

/** Pull one square tile, reflecting past the image so the model still sees a full tile. */
export function extractTile(
  planar: Float32Array,
  width: number,
  height: number,
  channels: number,
  x: number,
  y: number,
  tile: number,
): Float32Array {
  const out = new Float32Array(channels * tile * tile);
  for (let channel = 0; channel < channels; channel += 1) {
    for (let row = 0; row < tile; row += 1) {
      const sourceY = reflectIndex(y + row, height);
      for (let column = 0; column < tile; column += 1) {
        const sourceX = reflectIndex(x + column, width);
        out[(channel * tile + row) * tile + column] = planar[(channel * height + sourceY) * width + sourceX] ?? 0;
      }
    }
  }
  return out;
}

export type UpscaleTile = {
  x: number;
  y: number;
  pixels: Float32Array;
};

function edgeWeight(local: number, origin: number, tile: number, overlap: number, full: number): number {
  let weight = 1;
  if (overlap > 0 && origin > 0 && local < overlap) weight = Math.min(weight, (local + 1) / overlap);
  if (overlap > 0 && origin + tile < full) {
    const fromEnd = tile - 1 - local;
    if (fromEnd < overlap) weight = Math.min(weight, (fromEnd + 1) / overlap);
  }
  return weight;
}

/** Linear blend in the overlap. Output pixels outside the valid image are dropped. */
export function blendUpscale(
  tiles: UpscaleTile[],
  width: number,
  height: number,
  channels: number,
  overlap: number,
  scale: number,
): Float32Array {
  const outWidth = width * scale;
  const outHeight = height * scale;
  const overlapOut = overlap * scale;
  const acc = new Float32Array(channels * outHeight * outWidth);
  const weights = new Float32Array(outHeight * outWidth);
  for (const tile of tiles) {
    const side = Math.round(Math.sqrt(tile.pixels.length / channels));
    const originX = tile.x * scale;
    const originY = tile.y * scale;
    for (let row = 0; row < side; row += 1) {
      const targetY = originY + row;
      if (targetY < 0 || targetY >= outHeight) continue;
      const weightY = edgeWeight(row, originY, side, overlapOut, outHeight);
      for (let column = 0; column < side; column += 1) {
        const targetX = originX + column;
        if (targetX < 0 || targetX >= outWidth) continue;
        const weight = weightY * edgeWeight(column, originX, side, overlapOut, outWidth);
        const pixel = targetY * outWidth + targetX;
        weights[pixel] = (weights[pixel] ?? 0) + weight;
        for (let channel = 0; channel < channels; channel += 1) {
          const offset = (channel * outHeight + targetY) * outWidth + targetX;
          acc[offset] = (acc[offset] ?? 0) + (tile.pixels[(channel * side + row) * side + column] ?? 0) * weight;
        }
      }
    }
  }
  const plane = outHeight * outWidth;
  for (let pixel = 0; pixel < plane; pixel += 1) {
    const weight = weights[pixel] || 1;
    for (let channel = 0; channel < channels; channel += 1) {
      const offset = channel * plane + pixel;
      acc[offset] = (acc[offset] ?? 0) / weight;
    }
  }
  return acc;
}

/** A finished upscale is saved only when its request is still the active one. */
export function upscaleRequestOpen(active: AbortSignal | null, request: AbortSignal): boolean {
  return active === request && !request.aborted;
}

export function clampReflectanceFloor(samples: Float32Array): void {
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] ?? 0;
    if (value < 0) samples[index] = 0;
  }
}

export function scaleSamples(bands: Float32Array[], mode: UpscaleNormalize): void {
  let max = 0;
  for (const band of bands) {
    for (const value of band) if (value > max) max = value;
  }
  const divisor = mode === "byte" ? (max > 255 ? 65535 : max > 1.5 ? 255 : 1) : 1;
  for (const band of bands) {
    for (let index = 0; index < band.length; index += 1) {
      const value = band[index] ?? 0;
      if (mode === "landsat") band[index] = max > 2 ? (value <= 0 ? 0 : clamp01(value * 0.0000275 - 0.2)) : clamp01(value);
      else if (mode === "unit") band[index] = max > 2 ? (value <= 0 ? 0 : clamp01(value * 0.0001)) : clamp01(value);
      else band[index] = clamp01(value / divisor);
    }
  }
}

export function planarToChunky(planar: Float32Array, width: number, height: number, channels: number): Float32Array {
  const chunky = new Float32Array(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        chunky[(y * width + x) * channels + channel] = planar[(channel * height + y) * width + x] ?? 0;
      }
    }
  }
  return chunky;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
