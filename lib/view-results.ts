import { passesCloud, sceneCloudPercent } from "@/lib/analysis";
import { sceneInDateRange } from "@/lib/dates";
import type { AccessFilter, ImageryResult, ResultSort } from "@/lib/types";

const CLOUD_LIMITED = new Set(["sentinel-2", "landsat", "hls"]);

export function sceneResults(results: ImageryResult[]): ImageryResult[] {
  return results.filter((result) => !result.catalogLink);
}

/** Sentinel-2, Landsat, and HLS use AOI clear percent when it is known, otherwise the scene cloud. Sentinel-1 and DEM stay. */
export function withinCloudLimit(result: ImageryResult, cloudMax: number, aoiClear?: number | null, aoiCloud?: number | null): boolean {
  if (!CLOUD_LIMITED.has(result.sourceId)) return true;
  return passesCloud(result, cloudMax, aoiClear, aoiCloud);
}

export function visibleScenes(
  results: ImageryResult[],
  access: AccessFilter,
  sourceId: string | null,
  sort: ResultSort,
  cloudMax = 100,
  clearById?: Record<string, number | null | undefined>,
  cloudById?: Record<string, number | null | undefined>,
  dates?: { from: string; to: string } | null,
): ImageryResult[] {
  const scenes = sceneResults(results).filter((result) => {
    if (dates && !sceneInDateRange(result, dates.from, dates.to)) return false;
    const aoiClear = clearById ? clearById[result.id] : null;
    const aoiCloud = cloudById ? cloudById[result.id] : undefined;
    if (!withinCloudLimit(result, cloudMax, aoiClear, aoiCloud)) return false;
    if (sourceId && result.sourceId !== sourceId) return false;
    if (access === "free") return result.priceKind === "free";
    if (access === "paid") return result.priceKind === "quote" || result.priceKind === "subscription";
    return true;
  });
  return scenes.sort((a, b) => compareScenes(a, b, sort, clearById, cloudById));
}

/** Catalog order for one page. Clearest uses area cloud when the search measured it. */
export function orderedResults(results: ImageryResult[], sort: ResultSort): ImageryResult[] {
  return [...results].sort((a, b) => compareScenes(a, b, sort));
}

/** Footprints stay off until asked. The selected scene can still outline. */
export function mapFootprints<T extends { selected: boolean }>(footprints: T[], showAll: boolean): T[] {
  if (showAll) return footprints;
  return footprints.filter((footprint) => footprint.selected);
}

function compareScenes(
  a: ImageryResult,
  b: ImageryResult,
  sort: ResultSort,
  clearById?: Record<string, number | null | undefined>,
  cloudById?: Record<string, number | null | undefined>,
): number {
  if (sort === "sharpest") {
    const resolution = (a.resolutionMeters ?? Number.POSITIVE_INFINITY) - (b.resolutionMeters ?? Number.POSITIVE_INFINITY);
    if (resolution !== 0) return resolution;
  }
  if (sort === "clearest") {
    const cloud = cloudValue(a, clearById, cloudById) - cloudValue(b, clearById, cloudById);
    if (cloud !== 0) return cloud;
  }
  const aTime = sceneTime(a);
  const bTime = sceneTime(b);
  return sort === "oldest" ? aTime - bTime : bTime - aTime;
}

function sceneTime(result: ImageryResult): number {
  if (result.acquiredAt) {
    const parsed = Date.parse(result.acquiredAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  const match = /(\d{4})(\d{2})(\d{2})/.exec(result.itemId);
  if (!match) return 0;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return 0;
  return Date.parse(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
}

function cloudValue(
  result: ImageryResult,
  clearById?: Record<string, number | null | undefined>,
  cloudById?: Record<string, number | null | undefined>,
): number {
  const measured = cloudById?.[result.id];
  const area = measured != null && Number.isFinite(measured) ? measured : result.areaCloudCover;
  return sceneCloudPercent(result, clearById?.[result.id], area) ?? 101;
}
