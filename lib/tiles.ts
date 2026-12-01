const EARTH_CIRCUMFERENCE_METERS = 156543.03392804097;
const TITILER = "https://titiler.xyz/cog/tiles/WebMercatorQuad";

/** Zoom level where one tile pixel is about the scene's ground resolution, plus one for sharp display. */
export function nativeTileZoom(resolutionMeters: number | null, latitude: number): number {
  const meters = resolutionMeters && resolutionMeters > 0 ? resolutionMeters : 1;
  const lat = Math.min(Math.abs(latitude), 75);
  const metersPerPixel = EARTH_CIRCUMFERENCE_METERS * Math.cos((lat * Math.PI) / 180);
  const zoom = Math.log2(metersPerPixel / meters);
  return Math.max(8, Math.min(22, Math.round(zoom) + 1));
}

/** Map zoom where the scene is about one screen pixel per ground sample, capped so a tiny upload fills the view. */
export function nativeMapZoom(resolutionMeters: number | null, latitude: number): number {
  if (!resolutionMeters || resolutionMeters <= 0) return 15;
  return Math.max(10, Math.min(20, nativeTileZoom(resolutionMeters, latitude) - 1));
}

/** Fit a scene only when it misses the view or is smaller than the view. Otherwise keep the camera. */
export function sceneSelectionFit(
  scene: [number, number, number, number],
  view: [number, number, number, number],
  resolutionMeters: number | null,
  latitude: number,
): number | null {
  const intersects = scene[0] < view[2] && scene[2] > view[0] && scene[1] < view[3] && scene[3] > view[1];
  const smaller = Math.abs(scene[2] - scene[0]) < Math.abs(view[2] - view[0]) && Math.abs(scene[3] - scene[1]) < Math.abs(view[3] - view[1]);
  if (!intersects || smaller) return sceneFitZoom(scene, resolutionMeters, latitude);
  return null;
}

/** Zoom that fits a scene in the view. A small footprint wins over the search zoom. */
export function sceneFitZoom(
  bbox: [number, number, number, number],
  resolutionMeters: number | null,
  latitude: number,
): number {
  const lat = Math.min(Math.abs(latitude), 75);
  const cos = Math.cos((lat * Math.PI) / 180);
  const widthM = Math.abs(bbox[2] - bbox[0]) * 111_320 * cos;
  const heightM = Math.abs(bbox[3] - bbox[1]) * 111_320;
  const span = Math.max(widthM, heightM, 1);
  const metersPerPixel = EARTH_CIRCUMFERENCE_METERS * cos;
  const fitted = Math.log2(metersPerPixel / (span / 280));
  return Math.max(nativeMapZoom(resolutionMeters, latitude), Math.max(10, Math.min(20, fitted)));
}

export function sentinelCogTileUrl(href: string, z: number, x: number, y: number): string {
  const params = new URLSearchParams({ url: href });
  return `${TITILER}/${z}/${x}/${y}.png?${params.toString()}`;
}

/** Sentinel-1 GRD measurement is amplitude. Stretch it in decibels for the overlay. */
export function radarTileUrl(href: string, z: number, x: number, y: number, rescale = "26,52"): string {
  const params = radarParams(href, rescale);
  return `${TITILER}/${z}/${x}/${y}.png?${params.toString()}`;
}

export function radarPreviewUrl(href: string, rescale = "26,52"): string {
  const params = radarParams(href, rescale);
  params.set("max_size", "512");
  return `https://titiler.xyz/cog/preview.png?${params.toString()}`;
}

export const RADAR_EXPRESSION = "10*log10(b1*b1)";

function radarParams(href: string, rescale: string): URLSearchParams {
  // Earth Search GRD is uint16 amplitude, not sigma0. 10*log10(b1*b1) is amplitude in dB.
  // The rescale is that scene's 2nd–98th percentile; 26,52 is only the fallback.
  return new URLSearchParams({
    url: href,
    expression: RADAR_EXPRESSION,
    rescale,
    colormap_name: "gray",
  });
}

/** Turn a statistics payload into a `low,high` rescale. Falls back when the percentiles are missing. */
export function dBPercentileRescale(stats: unknown): string {
  const pair = findPercentiles(stats);
  if (!pair) return "26,52";
  const low = Math.min(pair[0], pair[1]);
  const high = Math.max(pair[0], pair[1]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high - low < 0.5) return "26,52";
  return `${trim(low)},${trim(high)}`;
}

function findPercentiles(value: unknown): [number, number] | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const low = numberField(record, "percentile_2");
  const high = numberField(record, "percentile_98");
  if (low != null && high != null) return [low, high];
  for (const child of Object.values(record)) {
    const found = findPercentiles(child);
    if (found) return found;
  }
  return null;
}

function numberField(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function trim(value: number): string {
  return (Math.round(value * 10) / 10).toString();
}

export function planetaryTileUrl(collection: "naip" | "landsat-c2-l2", item: string, z: number, x: number, y: number, query: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/collections/${collection}/items/${encodeURIComponent(item)}/tiles/WebMercatorQuad/${z}/${x}/${y}@2x.png?${query}`;
}

export function fullFileHref(assets: { id: string; role: string; href: string | null; downloadPath: string | null }[]): string | null {
  const files = assets.filter((asset) => asset.role === "full" && (asset.href || asset.downloadPath));
  const preferred = files.find((asset) => asset.id === "visual" || asset.id === "image") ?? files[0];
  if (!preferred) return null;
  return preferred.downloadPath ?? preferred.href;
}
