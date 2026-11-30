import type { AccessFilter, ImageryResult, ResultSort } from "@/lib/types";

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
): ImageryResult[] {
  const scenes = sceneResults(results).filter((result) => {
    if (!withinCloudLimit(result, cloudMax)) return false;
    if (sourceId && result.sourceId !== sourceId) return false;
    if (access === "free") return result.priceKind === "free";
    if (access === "paid") return result.priceKind === "quote" || result.priceKind === "subscription";
    return true;
  });
  return scenes.sort((a, b) => compareScenes(a, b, sort));
}

/** Footprints stay off until asked. The selected scene can still outline. */
export function mapFootprints<T extends { selected: boolean }>(footprints: T[], showAll: boolean): T[] {
  if (showAll) return footprints;
  return footprints.filter((footprint) => footprint.selected);
}

function compareScenes(a: ImageryResult, b: ImageryResult, sort: ResultSort): number {
  if (sort === "sharpest") {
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
