import { geometryBBox } from "@/lib/geo";
import { NDVI_ENABLED, supportsNdvi } from "@/lib/ndvi";
import { fullFileHref } from "@/lib/tiles";
import type { AreaGeometry, BBox } from "@/lib/types";

/** Catalogs whose full file is a COG Nadir can window to the search area. */
export const CLIP_SOURCES = new Set(["sentinel-2", "sentinel-1", "hls", "landsat", "naip", "copernicus-dem"]);

/** Default analysis file: reflectance or the band stack when that product exists, otherwise the main file. An area clips it. */
export function analysisDownloadHref(
  sourceId: string,
  assets: { id: string; role: string; href: string | null; downloadPath: string | null }[],
  geometry: AreaGeometry | null,
): string | null {
  if (sourceId === "sentinel-1" && !geometry) return null;
  const full = fullFileHref(assets);
  if (!full) return null;
  if (!geometry || !CLIP_SOURCES.has(sourceId)) return full;
  const area = areaDownloadHref(full, geometryBBox(geometry));
  if (!area) return full;
  if (sourceId === "sentinel-2") return reflectanceHref(area, false, false);
  return area;
}

export function ndviDownloadHref(sourceId: string, itemId: string, geometry: AreaGeometry | null): string | null {
  if (!NDVI_ENABLED || !supportsNdvi(sourceId)) return null;
  const params = new URLSearchParams({ source: sourceId, item: itemId, asset: "ndvi" });
  if (geometry && CLIP_SOURCES.has(sourceId)) {
    params.set("clip", "1");
    params.set("bbox", geometryBBox(geometry).map((value) => value.toFixed(5)).join(","));
  }
  return `/api/download?${params.toString()}`;
}

export function areaDownloadHref(downloadPath: string, bbox: BBox): string | null {
  if (!downloadPath.startsWith("/api/")) return null;
  const url = new URL(downloadPath, "https://nadir.local");
  url.searchParams.set("clip", "1");
  url.searchParams.set("bbox", bbox.map((value) => value.toFixed(5)).join(","));
  return `${url.pathname}?${url.searchParams.toString()}`;
}

export function reflectanceHref(areaHref: string, edges: boolean, scl: boolean): string {
  const url = new URL(areaHref, "https://nadir.local");
  url.searchParams.set("product", "reflectance");
  if (edges) url.searchParams.set("edges", "1");
  else url.searchParams.delete("edges");
  if (scl) url.searchParams.set("scl", "1");
  else url.searchParams.delete("scl");
  return `${url.pathname}?${url.searchParams.toString()}`;
}

export function parseClipBBox(value: string | null): BBox | null {
  if (!value) return null;
  const parts = value.split(",").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const [west, south, east, north] = parts;
  if (west == null || south == null || east == null || north == null) return null;
  if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) return null;
  return [west, south, east, north];
}
