import type { MaskKind } from "@/lib/analysis";

export type BandPlan = {
  maskHref: string | null;
  maskKind: MaskKind | null;
};

type Asset = { href?: string };

/** Which COG each optical catalog uses for the clear-pixel mask. */
export function bandPlan(sourceId: string, assets: Record<string, Asset | undefined> | undefined): BandPlan | null {
  const href = (name: string) => {
    const value = assets?.[name]?.href;
    return typeof value === "string" && value.length > 0 ? value : null;
  };
  if (sourceId === "sentinel-2") {
    const mask = href("scl");
    return { maskHref: mask, maskKind: mask ? "scl" : null };
  }
  if (sourceId === "landsat") {
    const mask = href("qa_pixel");
    return { maskHref: mask, maskKind: mask ? "qa" : null };
  }
  if (sourceId === "hls") {
    const mask = href("Fmask") ?? href("fmask");
    return { maskHref: mask, maskKind: mask ? "fmask" : null };
  }
  return null;
}
