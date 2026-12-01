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

export function sentinelCogTileUrl(href: string, z: number, x: number, y: number): string {
  const params = new URLSearchParams({ url: href });
  return `${TITILER}/${z}/${x}/${y}.png?${params.toString()}`;
}

/** Sentinel-1 GRD measurement is amplitude. Stretch it in decibels for the overlay. */
export function radarTileUrl(href: string, z: number, x: number, y: number): string {
  const params = radarParams(href);
  return `${TITILER}/${z}/${x}/${y}.png?${params.toString()}`;
}

export function radarPreviewUrl(href: string): string {
  const params = radarParams(href);
  params.set("max_size", "512");
  return `https://titiler.xyz/cog/preview.png?${params.toString()}`;
}

function radarParams(href: string): URLSearchParams {
  // Earth Search GRD is uint16 amplitude, not sigma0. 10*log10(b1) lands around +15 to +25 dB,
  // so a -25,0 clip paints the scene white. 10*log10(b1*b1) is amplitude in dB; 26–52 is the
  // percentile window measured on real VV and VH scenes.
  return new URLSearchParams({
    url: href,
    expression: "10*log10(b1*b1)",
    rescale: "26,52",
    colormap_name: "gray",
  });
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
