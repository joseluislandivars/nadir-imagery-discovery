import type { GeoTIFFImage } from "geotiff";
import { AreaError } from "@/lib/geo";
import { encodeSamples, ensureGdalTags, planStripedGeoTiff, type SampleKind } from "@/lib/geotiff-write";

const ROWS_PER_STRIP = 64;
const GAMMA0_UNITS = "linear gamma0";

/** Stack VV and VH into one striped GeoTIFF. Rows are read as the response is consumed. */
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
  const kind = widest(kindOf(vv), kindOf(vh));
  const radiometry = await bandRadiometry(vv);
  const plan = planStripedGeoTiff({
    width,
    height,
    channels: 2,
    kind,
    originX: minX,
    originY: maxY,
    pixelX: (maxX - minX) / width,
    pixelY: (maxY - minY) / height,
    epsg,
    nodata,
    rowsPerStrip: ROWS_PER_STRIP,
    bands: [
      { description: "VV", color: "Undefined", units: GAMMA0_UNITS, ...radiometry },
      { description: "VH", color: "Undefined", units: GAMMA0_UNITS, ...radiometry },
    ],
  });
  let row = 0;
  let headerSent = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (signal?.aborted) {
        controller.error(new AreaError("That download is not available."));
        return;
      }
      if (!headerSent) {
        controller.enqueue(plan.header);
        headerSent = true;
        return;
      }
      if (row >= height) {
        controller.close();
        return;
      }
      const bottom = Math.min(height, row + ROWS_PER_STRIP);
      const left = await readPlane(vv, width, row, bottom, nodata);
      const right = await readPlane(vh, width, row, bottom, nodata);
      controller.enqueue(encodeSamples(interleave(left, right, kind), kind));
      row = bottom;
    },
  });
  return { stream, totalBytes: plan.totalBytes };
}

async function readPlane(image: GeoTIFFImage, width: number, top: number, bottom: number, nodata: number): Promise<ArrayLike<number>> {
  const raster = await image.readRasters({
    window: [0, top, width, bottom],
    samples: [0],
    interleave: false,
    fillValue: nodata,
  });
  const values = Array.isArray(raster) ? raster[0] : raster;
  if (!values || values.length !== width * (bottom - top)) throw new AreaError("That download is not available.");
  return values;
}

function interleave(left: ArrayLike<number>, right: ArrayLike<number>, kind: SampleKind): ArrayLike<number> {
  const count = left.length;
  const out = kind === "float32" ? new Float32Array(count * 2) : kind === "int16" ? new Int16Array(count * 2) : kind === "uint16" ? new Uint16Array(count * 2) : new Uint8Array(count * 2);
  for (let index = 0; index < count; index += 1) {
    out[index * 2] = left[index] ?? 0;
    out[index * 2 + 1] = right[index] ?? 0;
  }
  return out;
}

function kindOf(image: GeoTIFFImage): SampleKind {
  const format = image.getSampleFormat(0);
  const bits = image.getBitsPerSample(0);
  if (format === 3 || bits === 32) return "float32";
  if (format === 2) return "int16";
  if (bits <= 8) return "uint8";
  return "uint16";
}

function widest(left: SampleKind, right: SampleKind): SampleKind {
  const rank: Record<SampleKind, number> = { uint8: 0, uint16: 1, int16: 2, float32: 3 };
  return rank[left] >= rank[right] ? left : right;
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
