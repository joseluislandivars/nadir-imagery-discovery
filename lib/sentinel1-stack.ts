import { open, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { GeoTIFFImage } from "geotiff";
import { AreaError } from "@/lib/geo";
import { ensureGdalTags, planTiledGeoTiff } from "@/lib/geotiff-write";

const TILE = 512;
const GAMMA0_UNITS = "linear gamma0";

/** Stack VV and VH into one tiled, deflate-compressed GeoTIFF. */
export async function stackRtcImages(
  vv: GeoTIFFImage,
  vh: GeoTIFFImage,
  signal?: AbortSignal,
): Promise<{ stream: ReadableStream<Uint8Array>; totalBytes: number }> {
  ensureGdalTags();
  const width = vv.getWidth();
  const height = vv.getHeight();
  if (vh.getWidth() !== width || vh.getHeight() !== height || width < 2 || height < 2) {
    throw new AreaError("That download is not available.");
  }
  let extent: number[];
  try {
    extent = vv.getBoundingBox();
  } catch {
    throw new AreaError("That download is not available.");
  }
  const epsg = Number(vv.getGeoKeys()?.ProjectedCSTypeGeoKey || vv.getGeoKeys()?.GeographicTypeGeoKey || 0);
  if (!epsg || extent.length < 4) throw new AreaError("That download is not available.");
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const nodataValue = vv.getGDALNoData();
  const nodata = nodataValue == null || !Number.isFinite(nodataValue) ? -32768 : nodataValue;
  const radiometry = await bandRadiometry(vv);
  const tilesX = Math.ceil(width / TILE);
  const tilesY = Math.ceil(height / TILE);
  const directory = await mkdtemp(join(tmpdir(), "nadir-s1-"));
  const tilePath = join(directory, "tiles.bin");
  const handle = await open(tilePath, "w+");
  const counts: number[] = [];
  let cursor = 0;
  try {
    for (let tileY = 0; tileY < tilesY; tileY += 1) {
      if (signal?.aborted) throw new AreaError("That download is not available.");
      const top = tileY * TILE;
      const bottom = Math.min(height, top + TILE);
      const vvRow = await readWindow(vv, 0, top, width, bottom, nodata);
      const vhRow = await readWindow(vh, 0, top, width, bottom, nodata);
      const cols = width;
      const rows = bottom - top;
      for (let tileX = 0; tileX < tilesX; tileX += 1) {
        const samples = new Float32Array(TILE * TILE * 2);
        samples.fill(Number.NaN);
        const left = tileX * TILE;
        const tileCols = Math.min(TILE, width - left);
        for (let row = 0; row < rows; row += 1) {
          const sourceBase = row * cols + left;
          let target = row * TILE * 2;
          for (let col = 0; col < tileCols; col += 1) {
            const source = sourceBase + col;
            samples[target] = measured(vvRow[source], nodata);
            samples[target + 1] = measured(vhRow[source], nodata);
            target += 2;
          }
        }
        const compressed = deflateSync(encodeFloatPredictor(samples, TILE, TILE, 2));
        await handle.write(compressed, 0, compressed.length, cursor);
        counts.push(compressed.length);
        cursor += compressed.length;
      }
    }
  } catch (error) {
    await handle.close();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  const plan = planTiledGeoTiff({
    width,
    height,
    channels: 2,
    kind: "float32",
    originX: minX,
    originY: maxY,
    pixelX: (maxX - minX) / width,
    pixelY: (maxY - minY) / height,
    epsg,
    nodata: "nan",
    tileWidth: TILE,
    tileHeight: TILE,
    tileByteCounts: counts,
    bands: [
      { description: "VV", color: "Undefined", units: GAMMA0_UNITS, ...radiometry },
      { description: "VH", color: "Undefined", units: GAMMA0_UNITS, ...radiometry },
    ],
  });
  let headerSent = false;
  let fileOffset = 0;
  let closed = false;
  const cleanup = async () => {
    if (closed) return;
    closed = true;
    await handle.close().catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
  };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (signal?.aborted) throw new AreaError("That download is not available.");
        if (!headerSent) {
          controller.enqueue(plan.header);
          headerSent = true;
          return;
        }
        if (fileOffset >= cursor) {
          controller.close();
          await cleanup();
          return;
        }
        const size = Math.min(1024 * 1024, cursor - fileOffset);
        const buffer = Buffer.alloc(size);
        const { bytesRead } = await handle.read(buffer, 0, size, fileOffset);
        if (!bytesRead) {
          controller.close();
          await cleanup();
          return;
        }
        fileOffset += bytesRead;
        controller.enqueue(buffer.subarray(0, bytesRead));
      } catch (error) {
        await cleanup();
        controller.error(error instanceof AreaError ? error : new AreaError("That download is not available."));
      }
    },
    cancel() {
      return cleanup();
    },
  });
  return { stream, totalBytes: plan.totalBytes };
}

export type RtcFrame = {
  width: number;
  height: number;
  tilesX: number;
  tilesY: number;
  epsg: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  nodata: number;
  radiometry: { scale?: number; offset?: number };
  headerLength: number;
};

export async function rtcFrame(vv: GeoTIFFImage, vh: GeoTIFFImage): Promise<RtcFrame> {
  const width = vv.getWidth();
  const height = vv.getHeight();
  if (vh.getWidth() !== width || vh.getHeight() !== height || width < 2 || height < 2) {
    throw new AreaError("That download is not available.");
  }
  let extent: number[];
  try {
    extent = vv.getBoundingBox();
  } catch {
    throw new AreaError("That download is not available.");
  }
  const epsg = Number(vv.getGeoKeys()?.ProjectedCSTypeGeoKey || vv.getGeoKeys()?.GeographicTypeGeoKey || 0);
  if (!epsg || extent.length < 4) throw new AreaError("That download is not available.");
  const [minX, minY, maxX, maxY] = extent as [number, number, number, number];
  const nodataValue = vv.getGDALNoData();
  const nodata = nodataValue == null || !Number.isFinite(nodataValue) ? -32768 : nodataValue;
  const radiometry = await bandRadiometry(vv);
  const tilesX = Math.ceil(width / TILE);
  const tilesY = Math.ceil(height / TILE);
  const frame = { width, height, tilesX, tilesY, epsg, minX, minY, maxX, maxY, nodata, radiometry, headerLength: 0 };
  frame.headerLength = planRtc(frame, new Uint32Array(tilesX * tilesY)).header.byteLength;
  return frame;
}

export function planRtc(frame: RtcFrame, counts: ArrayLike<number>): { header: Uint8Array; totalBytes: number } {
  return planTiledGeoTiff({
    width: frame.width,
    height: frame.height,
    channels: 2,
    kind: "float32",
    originX: frame.minX,
    originY: frame.maxY,
    pixelX: (frame.maxX - frame.minX) / frame.width,
    pixelY: (frame.maxY - frame.minY) / frame.height,
    epsg: frame.epsg,
    nodata: "nan",
    tileWidth: TILE,
    tileHeight: TILE,
    tileByteCounts: Array.from(counts),
    bands: [
      { description: "VV", color: "Undefined", units: GAMMA0_UNITS, ...frame.radiometry },
      { description: "VH", color: "Undefined", units: GAMMA0_UNITS, ...frame.radiometry },
    ],
  });
}

/** A short run of tiles read once per band, then compressed and dropped. Never the whole scene. */
export async function compressRtcStrip(vv: GeoTIFFImage, vh: GeoTIFFImage, frame: RtcFrame, tileX: number, tileY: number, count: number): Promise<Buffer[]> {
  const left = tileX * TILE;
  const top = tileY * TILE;
  const right = Math.min(frame.width, left + count * TILE);
  const bottom = Math.min(frame.height, top + TILE);
  const [vvValues, vhValues] = await Promise.all([
    readWindow(vv, left, top, right, bottom, frame.nodata),
    readWindow(vh, left, top, right, bottom, frame.nodata),
  ]);
  const cols = right - left;
  const rows = bottom - top;
  const tiles: Buffer[] = [];
  for (let local = 0; local < count; local += 1) {
    const samples = new Float32Array(TILE * TILE * 2);
    samples.fill(Number.NaN);
    const tileCols = Math.min(TILE, cols - local * TILE);
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < tileCols; col += 1) {
        const source = row * cols + local * TILE + col;
        const target = (row * TILE + col) * 2;
        samples[target] = measured(vvValues[source], frame.nodata);
        samples[target + 1] = measured(vhValues[source], frame.nodata);
      }
    }
    tiles.push(deflateSync(encodeFloatPredictor(samples, TILE, TILE, 2)));
  }
  return tiles;
}

function measured(value: number | undefined, nodata: number): number {
  if (value == null || !Number.isFinite(value) || value === nodata) return Number.NaN;
  return value;
}

async function readWindow(image: GeoTIFFImage, left: number, top: number, right: number, bottom: number, nodata: number): Promise<ArrayLike<number>> {
  const raster = await image.readRasters({
    window: [left, top, right, bottom],
    samples: [0],
    interleave: false,
    fillValue: nodata,
  });
  const values = Array.isArray(raster) ? raster[0] : raster;
  if (!values || values.length !== (right - left) * (bottom - top)) throw new AreaError("That download is not available.");
  return values;
}

/** TIFF floating-point predictor, the inverse of geotiff.js predictor 3. */
export function encodeFloatPredictor(samples: ArrayLike<number>, width: number, height: number, samplesPerPixel: number): Uint8Array {
  const bytesPerSample = 4;
  const stride = samplesPerPixel;
  const rowBytes = width * samplesPerPixel * bytesPerSample;
  const out = new Uint8Array(height * rowBytes);
  const view = new DataView(out.buffer);
  for (let index = 0; index < samples.length; index += 1) view.setFloat32(index * 4, samples[index] ?? Number.NaN, true);
  for (let y = 0; y < height; y += 1) {
    const row = out.subarray(y * rowBytes, (y + 1) * rowBytes);
    const copy = row.slice();
    const count = rowBytes / bytesPerSample;
    for (let index = 0; index < count; index += 1) {
      for (let byte = 0; byte < bytesPerSample; byte += 1) {
        row[(bytesPerSample - byte - 1) * count + index] = copy[bytesPerSample * index + byte] ?? 0;
      }
    }
    for (let index = row.length - stride - 1; index >= 0; index -= 1) {
      row[index + stride] = ((row[index + stride] ?? 0) - (row[index] ?? 0)) & 255;
    }
  }
  return out;
}

async function bandRadiometry(image: GeoTIFFImage): Promise<{ scale?: number; offset?: number }> {
  try {
    const parsed = await image.getGDALMetadata(0);
    const scale = numeric(parsed?.SCALE);
    const offset = numeric(parsed?.OFFSET);
    return { ...(scale != null ? { scale } : {}), ...(offset != null ? { offset } : {}) };
  } catch {
    return {};
  }
}

function numeric(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}
