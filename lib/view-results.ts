import { coveragePercent } from "@/lib/geo";
import type { AccessFilter, AreaGeometry, ImageryResult, ResultSort } from "@/lib/types";

const CLOUD_LIMITED = new Set(["sentinel-2", "landsat"]);

export function sceneResults(results: ImageryResult[]): ImageryResult[] {
  return results.filter((result) => !result.catalogLink);
}

/** Sentinel-2 and Landsat scenes above the limit drop out. Missing cloud values and other catalogs stay. */
export function withinCloudLimit(result: ImageryResult, cloudMax: number): boolean {
  if (!CLOUD_LIMITED.has(result.sourceId) || result.cloudCover == null) return true;
  return result.cloudCover <= cloudMax;
}

export function visibleScenes(
  results: ImageryResult[],
  access: AccessFilter,
  sourceId: string | null,
  sort: ResultSort,
  cloudMax = 100,
  overlap?: { geometry: AreaGeometry | null; point: boolean },
): ImageryResult[] {
  const scenes = sceneResults(results).filter((result) => {
    if (!withinCloudLimit(result, cloudMax)) return false;
    if (sourceId && result.sourceId !== sourceId) return false;
    if (access === "free") return result.priceKind === "free";
    if (access === "paid") return result.priceKind === "quote" || result.priceKind === "subscription";
    return true;
  });
  const coverage =
    sort === "overlap" && overlap && !overlap.point && overlap.geometry
      ? new Map(scenes.map((scene) => [scene.id, coveragePercent(overlap.geometry as AreaGeometry, scene.footprint)]))
      : null;
  return scenes.sort((a, b) => compareScenes(a, b, sort, coverage));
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
  coverage: Map<string, number> | null,
): number {
  if (sort === "overlap" && coverage) {
    const covered = (coverage.get(b.id) ?? 0) - (coverage.get(a.id) ?? 0);
    if (covered !== 0) return covered;
  }
  if (sort === "sharpest" || sort === "overlap") {
    const resolution = (a.resolutionMeters ?? Number.POSITIVE_INFINITY) - (b.resolutionMeters ?? Number.POSITIVE_INFINITY);
    if (resolution !== 0) return resolution;
  }
  if (sort === "clearest") {
    const cloud = (a.cloudCover ?? 101) - (b.cloudCover ?? 101);
    if (cloud !== 0) return cloud;
  }
  const aTime = a.acquiredAt ? Date.parse(a.acquiredAt) : 0;
  const bTime = b.acquiredAt ? Date.parse(b.acquiredAt) : 0;
  return bTime - aTime;
}
