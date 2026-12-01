import type { BBox } from "@/lib/types";

const COPERNICUS = "https://browser.dataspace.copernicus.eu/";
const EARTH_EXPLORER = "https://earthexplorer.usgs.gov/criteria";
const MAX_RANGE_DAYS = 180;

const SENTINEL_DATASET = {
  "sentinel-2": { datasetId: "S2_L2A_CDAS", layerId: "1_TRUE_COLOR" },
  "sentinel-1": { datasetId: "S1_CDAS_IW_VVVH", layerId: "IW-DV-VV-DECIBEL-GAMMA0-ORTHORECTIFIED" },
} as const;

export type PortalTarget = {
  center: [number, number] | null;
  zoom?: number | null;
  bbox?: BBox | null;
  from?: string | null;
  to?: string | null;
};

/** Copernicus Browser. A range longer than 180 days is omitted because the site clamps it. */
export function copernicusBrowserUrl(target: PortalTarget, mission: "sentinel-2" | "sentinel-1"): string {
  const url = new URL(COPERNICUS);
  const center = target.center ?? centerOf(target.bbox ?? null);
  if (center) {
    url.searchParams.set("lat", center[1].toFixed(5));
    url.searchParams.set("lng", center[0].toFixed(5));
  }
  url.searchParams.set("zoom", String(zoomOf(target)));
  const dataset = SENTINEL_DATASET[mission];
  url.searchParams.set("datasetId", dataset.datasetId);
  url.searchParams.set("layerId", dataset.layerId);
  const from = day(target.from);
  const to = day(target.to);
  if (from && to) {
    const span = daySpan(from, to);
    if (span != null && span <= MAX_RANGE_DAYS) {
      url.searchParams.set("fromTime", `${from}T00:00:00.000Z`);
      url.searchParams.set("toTime", `${to}T23:59:59.999Z`);
      url.searchParams.set("dateMode", span === 0 ? "SINGLE" : "TIME RANGE");
    }
  }
  return url.toString();
}

/**
 * EarthExplorer criteria URL. A query string on /criteria is redirected to the
 * homepage, which drops the area. The path form is the one the login return
 * address keeps, so the area is still there after sign-in. Dates are not part
 * of that documented link.
 */
export function earthExplorerUrl(target: PortalTarget, dataset = "landsat_ot_c2_l2"): string {
  const filter = aoiFilter(target);
  if (!filter) return "https://earthexplorer.usgs.gov/";
  const params = new URLSearchParams({
    node: "EE",
    dataset_name: dataset,
    aoiFilter: filter,
  });
  return `${EARTH_EXPLORER}/${params.toString()}`;
}

export function sceneAccountLink(result: {
  sourceId: string;
  bbox: BBox | null;
  acquiredAt: string | null;
  itemId?: string | null;
}): { href: string; label: string } | null {
  const acquired = day(result.acquiredAt);
  const target: PortalTarget = {
    center: centerOf(result.bbox),
    bbox: result.bbox,
    from: acquired,
    to: acquired,
  };
  if (result.sourceId === "sentinel-2" || result.sourceId === "sentinel-1") {
    if (!target.center) return null;
    return { href: copernicusBrowserUrl(target, result.sourceId), label: "Copernicus" };
  }
  if (result.sourceId === "landsat" || result.sourceId === "naip") {
    const href = earthExplorerUrl(target, result.sourceId === "naip" ? "naip" : "landsat_ot_c2_l2");
    if (!href.includes("aoiFilter")) return null;
    return { href, label: "EarthExplorer" };
  }
  if (result.sourceId === "aerial") {
    const center = target.center;
    if (!center) return null;
    const zoom = zoomForBounds(target.bbox ?? null, 16);
    const url = new URL("https://imagery.hotosm.org/browse");
    url.searchParams.set("lat", center[1].toFixed(5));
    url.searchParams.set("lon", center[0].toFixed(5));
    url.searchParams.set("zoom", String(zoom));
    if (result.itemId && /^[a-f0-9]{24}$/.test(result.itemId)) url.searchParams.set("selected_id", result.itemId);
    return { href: url.toString(), label: "OpenAerialMap" };
  }
  return null;
}

function zoomOf(target: PortalTarget): number {
  if (target.zoom != null && Number.isFinite(target.zoom)) {
    return Math.max(0, Math.min(22, Math.round(target.zoom)));
  }
  return zoomForBounds(target.bbox ?? null, 11);
}

function zoomForBounds(bbox: BBox | null, fallback: number): number {
  if (!bbox) return fallback;
  const span = Math.max(Math.abs(bbox[2] - bbox[0]), Math.abs(bbox[3] - bbox[1]), 0.01);
  return Math.max(5, Math.min(16, Math.round(Math.log2(360 / span))));
}

function aoiFilter(target: PortalTarget): string | null {
  const bbox = target.bbox;
  if (bbox) {
    const west = round5(bbox[0]);
    const south = round5(bbox[1]);
    const east = round5(bbox[2]);
    const north = round5(bbox[3]);
    if (west === east && south === north) return JSON.stringify([[south, west]]);
    return JSON.stringify([
      [south, west],
      [south, east],
      [north, east],
      [north, west],
      [south, west],
    ]);
  }
  if (!target.center) return null;
  return JSON.stringify([[round5(target.center[1]), round5(target.center[0])]]);
}

function centerOf(bbox: BBox | null): [number, number] | null {
  if (!bbox) return null;
  return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
}

function day(value: string | null | undefined): string | null {
  const day = value?.slice(0, 10) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function daySpan(from: string, to: string): number | null {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / 86_400_000);
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
