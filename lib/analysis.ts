import { displayedCloudPercent } from "@/lib/format";
import type { ImageryResult } from "@/lib/types";

export type MaskKind = "scl" | "fmask" | "qa";
export type ReflectanceScale = "unit" | "landsat";

const CLOUD_SOURCES = new Set(["sentinel-2", "landsat", "hls"]);
export const NDVI_SOURCES = new Set(["sentinel-2", "landsat", "hls"]);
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

export function reflectance(dn: number, scale: ReflectanceScale): number | null {
  if (!Number.isFinite(dn) || dn <= 0) return null;
  const value = scale === "landsat" ? dn * 0.0000275 - 0.2 : dn * 0.0001;
  if (value < -0.05 || value > 1.5) return null;
  return value;
}

export function ndvi(red: number, nir: number): number | null {
  const denom = nir + red;
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-6) return null;
  const value = (nir - red) / denom;
  if (!Number.isFinite(value)) return null;
  return Math.max(-1, Math.min(1, value));
}

export function meanNdvi(
  reds: ArrayLike<number>,
  nirs: ArrayLike<number>,
  inside: ArrayLike<boolean>,
  scale: ReflectanceScale,
): number | null {
  let total = 0;
  let counted = 0;
  const limit = Math.min(reds.length, nirs.length, inside.length);
  for (let index = 0; index < limit; index += 1) {
    if (!inside[index]) continue;
    const red = reflectance(reds[index] ?? Number.NaN, scale);
    const nir = reflectance(nirs[index] ?? Number.NaN, scale);
    if (red == null || nir == null) continue;
    const value = ndvi(red, nir);
    if (value == null) continue;
    total += value;
    counted += 1;
  }
  if (counted === 0) return null;
  return total / counted;
}

/** RdYlGn from -1 (red) through 0 (yellow) to 1 (green). */
export function ndviRgb(value: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (value + 1) / 2));
  const stops: [number, number, number, number][] = [
    [0, 215, 25, 28],
    [0.5, 255, 255, 191],
    [1, 26, 150, 65],
  ];
  const next = stops.findIndex((stop) => stop[0] >= t);
  const right = stops[Math.max(1, next)] ?? stops[2]!;
  const left = stops[Math.max(0, (next < 0 ? stops.length : next) - 1)] ?? stops[0]!;
  const span = right[0] - left[0] || 1;
  const mix = (t - left[0]) / span;
  return [
    Math.round(left[1] + (right[1] - left[1]) * mix),
    Math.round(left[2] + (right[2] - left[2]) * mix),
    Math.round(left[3] + (right[3] - left[3]) * mix),
  ];
}

export function cloudSourcesOnly(sourceId: string): boolean {
  return CLOUD_SOURCES.has(sourceId);
}

export function sceneCloudPercent(
  result: Pick<ImageryResult, "sourceId" | "cloudCover">,
  aoiClear: number | null | undefined,
): number | null {
  if (!CLOUD_SOURCES.has(result.sourceId)) return null;
  if (aoiClear != null && Number.isFinite(aoiClear)) return Math.max(0, Math.min(100, 100 - aoiClear));
  return result.cloudCover;
}

export function passesCloud(
  result: Pick<ImageryResult, "sourceId" | "cloudCover">,
  cloudMax: number,
  aoiClear: number | null | undefined,
): boolean {
  const cloud = sceneCloudPercent(result, aoiClear);
  if (cloud == null) return true;
  return displayedCloudPercent(cloud) <= cloudMax;
}

export type FlightPick = {
  resultId: string;
  flight: string;
  gapDays: number;
};

export function parseFlightDates(text: string): string[] {
  const found = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return [...new Set(found.filter((day) => day >= "1980-01-01" && day <= "2100-01-01"))].sort();
}

export function gapLabel(days: number): string {
  const span = Math.abs(days);
  return span === 1 ? "1 day" : `${span} days`;
}

export function flightPicks(
  scenes: Pick<ImageryResult, "id" | "sourceId" | "acquiredAt" | "cloudCover">[],
  flights: string[],
  windowDays: number,
  clearById: Record<string, number | null | undefined>,
  cloudMax: number,
): FlightPick[] {
  const window = Math.max(0, Math.min(30, Math.round(windowDays)));
  const picks: FlightPick[] = [];
  for (const flight of flights) {
    const best = new Map<string, { id: string; gap: number; clear: number }>();
    for (const scene of scenes) {
      if (!scene.acquiredAt) continue;
      const gap = dayGap(scene.acquiredAt, flight);
      if (gap == null || Math.abs(gap) > window) continue;
      if (!passesCloud(scene, cloudMax, clearById[scene.id])) continue;
      const clear = clearById[scene.id];
      const rank = clear != null && Number.isFinite(clear) ? clear : 101 - (scene.cloudCover ?? 100);
      const current = best.get(scene.sourceId);
      const better =
        !current ||
        Math.abs(gap) < Math.abs(current.gap) ||
        (Math.abs(gap) === Math.abs(current.gap) && rank > current.clear);
      if (better) best.set(scene.sourceId, { id: scene.id, gap, clear: rank });
    }
    for (const pick of best.values()) picks.push({ resultId: pick.id, flight, gapDays: pick.gap });
  }
  return picks.sort((a, b) => Math.abs(a.gapDays) - Math.abs(b.gapDays) || a.flight.localeCompare(b.flight) || a.resultId.localeCompare(b.resultId));
}

export function dayGap(acquiredAt: string, flight: string): number | null {
  const acquired = Date.parse(`${acquiredAt.slice(0, 10)}T00:00:00Z`);
  const target = Date.parse(`${flight}T00:00:00Z`);
  if (!Number.isFinite(acquired) || !Number.isFinite(target)) return null;
  return Math.round((acquired - target) / 86_400_000);
}
