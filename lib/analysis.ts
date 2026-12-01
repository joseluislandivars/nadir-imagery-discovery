import { displayedCloudPercent } from "@/lib/format";
import type { ImageryResult } from "@/lib/types";

export type MaskKind = "scl" | "fmask" | "qa";

const CLOUD_SOURCES = new Set(["sentinel-2", "landsat", "hls"]);
export const AOI_CLEAR_SOURCES = CLOUD_SOURCES;
export const CLOUD_FREE_SOURCES = new Set(["sentinel-1", "copernicus-dem"]);

/** Sentinel-2 L2A scene classification. Nodata, saturated, shadow, cloud, and cirrus are not clear. */
export function sclIsClear(value: number): boolean {
  return value === 2 || value === 4 || value === 5 || value === 6 || value === 7 || value === 11;
}

/** HLS Fmask. Cloud, cirrus, shadow, and adjacent-cloud bits are not clear. Water and snow stay clear. */
export function fmaskIsClear(value: number): boolean {
  const bits = value & 0xff;
  return (bits & 0b1111) === 0;
}

/** Landsat Collection 2 QA_PIXEL. Clear is bit 6, and fill pixels are excluded by the caller. */
export function qaPixelIsClear(value: number): boolean {
  return (value & 1) === 0 && (value & 64) !== 0;
}

export function clearPercent(mask: ArrayLike<number>, inside: ArrayLike<boolean>, kind: MaskKind): number | null {
  const test = kind === "scl" ? sclIsClear : kind === "fmask" ? fmaskIsClear : qaPixelIsClear;
  let counted = 0;
  let clear = 0;
  const limit = Math.min(mask.length, inside.length);
  for (let index = 0; index < limit; index += 1) {
    if (!inside[index]) continue;
    const value = mask[index];
    if (value == null || !Number.isFinite(value)) continue;
    if (kind === "scl" && value === 0) continue;
    if (kind === "qa" && (value & 1) !== 0) continue;
    counted += 1;
    if (test(value)) clear += 1;
  }
  if (counted === 0) return null;
  return (100 * clear) / counted;
}

export function cloudSourcesOnly(sourceId: string): boolean {
  return CLOUD_SOURCES.has(sourceId);
}

export function sceneCloudPercent(
  result: Pick<ImageryResult, "sourceId" | "cloudCover">,
  aoiClear: number | null | undefined,
  aoiCloud?: number | null,
): number | null {
  if (!CLOUD_SOURCES.has(result.sourceId)) return null;
  if (aoiCloud != null && Number.isFinite(aoiCloud)) return Math.max(0, Math.min(100, aoiCloud));
  if (aoiClear != null && Number.isFinite(aoiClear)) return Math.max(0, Math.min(100, 100 - aoiClear));
  return result.cloudCover;
}

export function passesCloud(
  result: Pick<ImageryResult, "sourceId" | "cloudCover">,
  cloudMax: number,
  aoiClear: number | null | undefined,
  aoiCloud?: number | null,
): boolean {
  if (!CLOUD_SOURCES.has(result.sourceId)) return true;
  if (result.sourceId !== "sentinel-2" && aoiClear === undefined && aoiCloud == null) return true;
  const cloud = sceneCloudPercent(result, aoiClear, aoiCloud);
  if (cloud == null) return true;
  return displayedCloudPercent(cloud) <= cloudMax;
}
