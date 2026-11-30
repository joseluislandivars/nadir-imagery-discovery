import type { AccessFilter, ImageryResult, ResultSort } from "@/lib/types";

export function sceneResults(results: ImageryResult[]): ImageryResult[] {
  return results.filter((result) => !result.catalogLink);
}

export function visibleScenes(
  results: ImageryResult[],
  access: AccessFilter,
  sourceId: string | null,
  sort: ResultSort,
): ImageryResult[] {
  const scenes = sceneResults(results).filter((result) => {
    if (sourceId && result.sourceId !== sourceId) return false;
    if (access === "free") return result.priceKind === "free";
    if (access === "paid") return result.priceKind === "quote" || result.priceKind === "subscription";
    return true;
  });
  return scenes.sort((a, b) => compareScenes(a, b, sort));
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
