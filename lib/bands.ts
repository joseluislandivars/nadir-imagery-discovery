import type { MaskKind, ReflectanceScale } from "@/lib/analysis";

export type BandPlan = {
  scale: ReflectanceScale;
  maskHref: string | null;
  maskKind: MaskKind | null;
  redHref: string | null;
  nirHref: string | null;
};

type Asset = { href?: string };

/** Which COG each optical catalog uses for cloud and NDVI. */
export function bandPlan(sourceId: string, assets: Record<string, Asset | undefined> | undefined): BandPlan | null {
  const href = (name: string) => {
    const value = assets?.[name]?.href;
    return typeof value === "string" && value.length > 0 ? value : null;
  };
  if (sourceId === "sentinel-2") {
    return {
      scale: "unit",
      maskHref: href("scl"),
      maskKind: href("scl") ? "scl" : null,
      redHref: href("red"),
      nirHref: href("nir") ?? href("nir08"),
    };
  }
  if (sourceId === "landsat") {
    return {
      scale: "landsat",
      maskHref: href("qa_pixel"),
      maskKind: href("qa_pixel") ? "qa" : null,
      redHref: href("red"),
      nirHref: href("nir08") ?? href("nir"),
    };
  }
  if (sourceId === "hls") {
    const mask = href("Fmask") ?? href("fmask");
    return {
      scale: "unit",
      maskHref: mask,
      maskKind: mask ? "fmask" : null,
      redHref: href("B04") ?? href("red"),
      nirHref: href("B08") ?? href("B8A") ?? href("B05") ?? href("nir"),
    };
  }
  return null;
}
