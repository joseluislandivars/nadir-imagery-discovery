import "server-only";

import maxarIndex from "@/data/maxar-events.json";
import { LIMITATIONS, SEARCHABLE_IDS } from "@/lib/catalog";
import { canonicalDownloadUrl } from "@/lib/download";
import { AreaError, areaKm2, geometriesIntersect, geometryBBox, geometryContainsPoint } from "@/lib/geo";
import { eventToResult, eventsOverlapping, type MaxarEvent } from "@/lib/maxar";
import { oamToResult, type OamRecord } from "@/lib/oam";
import { sentinel1Resolution, stacItemToResult, type StacFeature, type StacSourceProfile } from "@/lib/stac";
import type { AreaGeometry, ImageryResult, SearchRequest, SearchResponse, SourceStatus } from "@/lib/types";
import { planetaryTileUrl, sentinelCogTileUrl } from "@/lib/tiles";
import { isSafeItemId, resolvePublicHref } from "@/lib/urls";
import { cachedItem, fetchJson, rememberItem, signPlanetaryComputer, withUpstream } from "@/lib/server/runtime";

const EARTH_SEARCH = "https://earth-search.aws.element84.com/v1/search";
const PLANETARY_COMPUTER = "https://planetarycomputer.microsoft.com/api/stac/v1/search";
const LANDSAT_FORMULA = "gamma RGB 2.7, saturation 1.5, sigmoidal RGB 15 0.55";

const PROFILES: Record<string, StacSourceProfile> = {
  "sentinel-2": {
    sourceId: "sentinel-2",
    providerName: "ESA Copernicus",
    sourceName: "Sentinel-2 Collection 1 Level-2A",
    collectionId: "sentinel-2-c1-l2a",
    fallbackResolutionMeters: 10,
    resolutionNote: "10 m for the true-color image and the blue, green, red, and near-infrared bands. Other bands are 20 m or 60 m.",
    showTime: true,
    cloudApplicable: true,
    licenseName: "Copernicus Sentinel Data Legal Notice",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    licenseNote: "Free to use. Please attribute Copernicus Sentinel data.",
    coverageNote: "100 km tile from the global land archive.",
    preview: "thumbnail",
    downloads: "public",
    hostLabel: "AWS",
    fullResolutionNote: "The true-color GeoTIFF is the full-resolution color image. It is much larger than the browse preview on the map.",
    previewNote: "Browse JPEG fitted to the scene bounding box. It is not a precisely registered, full-resolution overlay.",
    shareAccessNote: "This scene is on a public catalog. The recipient does not need a provider account to preview or download it.",
  },
  "sentinel-1": {
    sourceId: "sentinel-1",
    providerName: "ESA Copernicus",
    sourceName: "Sentinel-1 Level-1 GRD",
    collectionId: "sentinel-1-grd",
    fallbackResolutionMeters: 20,
    resolutionNote: "Radar resolution for interferometric wide mode is about 20 m.",
    showTime: true,
    cloudApplicable: false,
    licenseName: "Copernicus Sentinel Data Legal Notice",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    licenseNote: "Free to use. Please attribute Copernicus Sentinel data.",
    coverageNote: "Radar swath. The footprint is the scene, not a color photo.",
    preview: "thumbnail",
    downloads: "public",
    hostLabel: "AWS",
    extraResolution: sentinel1Resolution,
    fullResolutionNote: "Full resolution is a radar measurement, not a color photo. A polarization GeoTIFF is often 0.5–1.5 GB.",
    previewNote: "Quicklook fitted to the scene bounding box. It is not a precisely registered overlay.",
    shareAccessNote: "This scene is on a public catalog. The recipient does not need a provider account. The file is large.",
  },
  landsat: {
    sourceId: "landsat",
    providerName: "USGS / NASA",
    sourceName: "Landsat Collection 2 Level-2",
    collectionId: "landsat-c2-l2",
    fallbackResolutionMeters: 30,
    resolutionNote: "30 m for the optical bands. The thermal band is 100 m.",
    showTime: true,
    cloudApplicable: true,
    licenseName: "Public domain",
    licenseUrl: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
    licenseNote: "USGS and NASA Landsat data are in the public domain.",
    coverageNote: "Landsat scene path and row.",
    preview: "tiles",
    downloads: "signed",
    hostLabel: "Planetary Computer",
    fullResolutionNote: "There is no single true-color file. Full resolution is stored as separate spectral bands. The color on the map is a rendering.",
    previewNote: "Rendered map tiles from the red, green, and blue bands. This is not the full-resolution download.",
    shareAccessNote: "Landsat is public. Nadir asks Planetary Computer for a short-lived download link when someone clicks a band. No account is required.",
  },
  naip: {
    sourceId: "naip",
    providerName: "USDA",
    sourceName: "National Agriculture Imagery Program",
    collectionId: "naip",
    fallbackResolutionMeters: null,
    resolutionNote: "Ground sample distance published with the scene.",
    showTime: false,
    cloudApplicable: false,
    licenseName: "Public domain",
    licenseUrl: null,
    licenseNote: "USDA NAIP imagery is in the public domain.",
    coverageNote: "United States aerial photography. A scene covers a local quarter-quad, not the whole country.",
    preview: "tiles",
    downloads: "signed",
    hostLabel: "Planetary Computer",
    fullResolutionNote: "The orthophoto GeoTIFF is the full-resolution image. The map shows rendered tiles, not that file.",
    previewNote: "Georeferenced tiles rendered from the orthophoto. This is not the full-resolution download.",
    shareAccessNote: "NAIP is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.",
  },
};

const ENDPOINTS: Record<string, string> = {
  "sentinel-2": EARTH_SEARCH,
  "sentinel-1": EARTH_SEARCH,
  landsat: PLANETARY_COMPUTER,
  naip: PLANETARY_COMPUTER,
};

type StacPage = { features?: StacFeature[]; numberMatched?: number };

export async function searchImagery(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
  const sources = (request.sources?.length ? request.sources : SEARCHABLE_IDS).filter((id) =>
    SEARCHABLE_IDS.includes(id),
  );
  if (sources.length === 0) throw new AreaError("Choose at least one catalog.");
  const settled = await Promise.all(
    sources.map(async (id) => {
      try {
        const hit = await withUpstream(() => searchSource(id, request, signal));
        const results = hit.results.filter((result) => footprintMatches(result, request));
        return {
          id,
          ok: true as const,
          results,
          status: { ...hit.status, returned: results.length, message: filteredMessage(hit.status.message, results.length, request) },
        };
      } catch (error) {
        const status: SourceStatus = {
          id,
          status: "error",
          message: error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "[url]").slice(0, 220) : "This catalog failed.",
          matched: null,
          returned: 0,
        };
        return { id, ok: false as const, results: [] as ImageryResult[], status };
      }
    }),
  );
  const results = settled.flatMap((hit) => hit.results);
  const statuses = settled.map((hit) => hit.status);
  return {
    results,
    sources: statuses,
    limitations: LIMITATIONS,
    searchedAt: new Date().toISOString(),
  };
}

export async function getImageryItem(source: string, item: string, signal?: AbortSignal): Promise<ImageryResult | null> {
  if (source === "maxar-open") {
    const event = maxarEvents().find((entry) => entry.id === item);
    return event ? eventToResult(event) : null;
  }
  const profile = PROFILES[source];
  if (!profile || !isSafeItemId(item)) return null;
  const feature = await loadStacItem(source, item, signal);
  return feature ? stacItemToResult(profile, feature) : null;
}

export async function previewUpstream(source: string, item: string, signal?: AbortSignal): Promise<string> {
  if (!isSafeItemId(item)) throw new AreaError("That scene id is not valid.");
  if (source === "landsat") return landsatPreview(item);
  if (source === "naip") return naipPreview(item);
  const feature = await loadStacItem(source, item, signal);
  const href = resolvePublicHref(feature?.assets?.thumbnail?.href);
  if (!href) throw new AreaError("This scene has no browse image.");
  return href;
}

export async function tileUpstream(
  source: string,
  item: string | null,
  root: string | null,
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal,
  ext?: string | null,
): Promise<string> {
  if (source === "landsat" && item && isSafeItemId(item)) {
    return planetaryTileUrl(
      "landsat-c2-l2",
      item,
      z,
      x,
      y,
      `assets=red&assets=green&assets=blue&color_formula=${encodeURIComponent(LANDSAT_FORMULA)}`,
    );
  }
  if (source === "naip" && item && isSafeItemId(item)) {
    return planetaryTileUrl("naip", item, z, x, y, `assets=image&asset_bidx=${encodeURIComponent("image|1,2,3")}`);
  }
  if (source === "sentinel-2" && item && isSafeItemId(item)) {
    const feature = await loadStacItem(source, item, signal);
    const href = resolvePublicHref(feature?.assets?.visual?.href);
    if (!href) throw new AreaError("This scene has no true-color image.");
    return sentinelCogTileUrl(href, z, x, y);
  }
  if (source === "aerial" && root) {
    const suffix = ext && /^(png|jpe?g|webp)$/.test(ext) ? `.${ext}` : "";
    return `https://tiles.openaerialmap.org/${root}/${z}/${x}/${y}${suffix}`;
  }
  throw new AreaError("This catalog has no map tiles.");
}

export async function resolveDownloadTarget(
  source: string,
  item: string,
  asset: string,
  signal?: AbortSignal,
): Promise<string> {
  if (source === "aerial") {
    if (asset !== "original" || !isSafeItemId(item)) throw new AreaError("That download is not available.");
    return resolveOamFile(item, signal);
  }
  return downloadUpstream(source, item, asset, signal);
}

async function downloadUpstream(
  source: string,
  item: string,
  asset: string,
  signal?: AbortSignal,
): Promise<string> {
  const profile = PROFILES[source];
  if (!profile || !isSafeItemId(item)) throw new AreaError("That download is not available.");
  const feature = await loadStacItem(source, item, signal);
  const file = feature?.assets?.[asset];
  if (!file?.href) throw new AreaError("That file is not in the catalog record.");
  if (profile.downloads === "public") {
    const href = resolvePublicHref(file.href);
    if (!href) throw new AreaError("That file is not on a public download host Nadir can link to.");
    return href;
  }
  if (!file.href.startsWith("https://")) throw new AreaError("That file has no HTTPS link.");
  return signPlanetaryComputer(file.href, signal);
}

async function resolveOamFile(item: string, signal?: AbortSignal): Promise<string> {
  const payload = await fetchJson<OamRecord | { results?: OamRecord[] }>(
    `https://api.openaerialmap.org/meta/${encodeURIComponent(item)}`,
    { signal, timeoutMs: 15_000 },
  );
  const wrapped = payload as { results?: OamRecord[]; uuid?: string };
  const record = Array.isArray(wrapped.results) ? wrapped.results[0] : wrapped;
  const href = canonicalDownloadUrl(record?.uuid);
  if (!href) throw new AreaError("That file is not on a download host Nadir can use.");
  return href;
}

async function searchSource(
  id: string,
  request: SearchRequest,
  signal?: AbortSignal,
): Promise<{ results: ImageryResult[]; status: SourceStatus }> {
  if (id === "aerial") return searchOam(request, signal);
  if (id === "maxar-open") return searchMaxar(request);
  const profile = PROFILES[id];
  const endpoint = ENDPOINTS[id];
  if (!profile || !endpoint) throw new Error("Unknown catalog.");
  const page = await stacSearch(endpoint, stacBody(profile, request), signal);
  for (const feature of page.features ?? []) rememberItem(`${id}:${feature.id}`, feature);
  const results = (page.features ?? [])
    .map((feature) => stacItemToResult(profile, feature))
    .filter((result): result is ImageryResult => result != null);
  const matched = typeof page.numberMatched === "number" ? page.numberMatched : null;
  return {
    results,
    status: {
      id,
      status: "ok",
      matched,
      returned: results.length,
      message:
        matched != null && matched > results.length
          ? `Showing the ${results.length} newest of ${matched.toLocaleString("en-US")}.`
          : null,
    },
  };
}

function stacBody(profile: StacSourceProfile, request: SearchRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    collections: [profile.collectionId],
    intersects: request.geometry,
    datetime: `${request.from}T00:00:00Z/${request.to}T23:59:59Z`,
    limit: 12,
    sortby: [{ field: "properties.datetime", direction: "desc" }],
  };
  if (profile.cloudApplicable && request.cloudCoverMax != null && request.cloudCoverMax < 100) {
    body.query = { "eo:cloud_cover": { lte: request.cloudCoverMax } };
  }
  return body;
}

async function stacSearch(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<StacPage> {
  try {
    return await postStac(endpoint, body, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    const fallback: Record<string, unknown> = { ...body, bbox: geometryBBox(body.intersects as AreaGeometry) };
    delete fallback.intersects;
    delete fallback.sortby;
    return postStac(endpoint, fallback, signal);
  }
}

async function postStac(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<StacPage> {
  return fetchJson<StacPage>(endpoint, {
    method: "POST",
    signal,
    timeoutMs: 18_000,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function loadStacItem(source: string, item: string, signal?: AbortSignal): Promise<StacFeature | null> {
  const key = `${source}:${item}`;
  const cached = cachedItem(key);
  if (cached) return cached;
  const profile = PROFILES[source];
  const endpoint = ENDPOINTS[source];
  if (!profile || !endpoint) return null;
  const page = await withUpstream(() =>
    postStac(endpoint, { collections: [profile.collectionId], ids: [item], limit: 1 }, signal),
  );
  const feature = page.features?.[0] ?? null;
  if (feature) rememberItem(key, feature);
  return feature;
}

async function searchOam(
  request: SearchRequest,
  signal?: AbortSignal,
): Promise<{ results: ImageryResult[]; status: SourceStatus }> {
  const bbox = geometryBBox(request.geometry);
  const url = new URL("https://api.openaerialmap.org/meta");
  url.searchParams.set("bbox", bbox.join(","));
  url.searchParams.set("limit", "20");
  url.searchParams.set("acquisition_from", request.from);
  url.searchParams.set("acquisition_to", request.to);
  let payload: { results?: OamRecord[]; meta?: { found?: number } };
  try {
    payload = await fetchJson(url.href, { signal, timeoutMs: 15_000 });
  } catch {
    url.searchParams.delete("acquisition_from");
    url.searchParams.delete("acquisition_to");
    payload = await fetchJson(url.href, { signal, timeoutMs: 15_000 });
  }
  const results = (payload.results ?? [])
    .map((record) => oamToResult(record))
    .filter((result): result is ImageryResult => result != null)
    .filter((result) => {
      if (!result.acquiredAt) return true;
      const day = result.acquiredAt.slice(0, 10);
      return day >= request.from && day <= request.to;
    })
    .slice(0, 12);
  return {
    results,
    status: {
      id: "aerial",
      status: "ok",
      matched: payload.meta?.found ?? null,
      returned: results.length,
      message: results.length === 0 ? "No community uploads in this area and date range." : null,
    },
  };
}

function searchMaxar(request: SearchRequest): { results: ImageryResult[]; status: SourceStatus } {
  const matches = eventsOverlapping(maxarEvents(), request.geometry, request.from, request.to).slice(0, 8);
  return {
    results: matches.map(eventToResult),
    status: {
      id: "maxar-open",
      status: "ok",
      matched: matches.length,
      returned: matches.length,
      message:
        matches.length === 0
          ? `No open-data events in these dates. The bundled event list was generated ${maxarGeneratedAt()}.`
          : `Event list generated ${maxarGeneratedAt()}. These are disaster activations, not single scenes.`,
    },
  };
}

function maxarEvents(): MaxarEvent[] {
  return maxarIndex.events as MaxarEvent[];
}

function footprintMatches(result: ImageryResult, request: SearchRequest): boolean {
  if (request.match === "point" && request.point) {
    return result.footprint != null && geometryContainsPoint(result.footprint, request.point[0], request.point[1]);
  }
  const km2 = areaKm2(request.geometry);
  const tiny = km2 > 0 && km2 < 0.01;
  if (request.match === "polygon" || (request.match !== "point" && tiny)) {
    return result.footprint != null && geometriesIntersect(request.geometry, result.footprint);
  }
  return true;
}

function filteredMessage(message: string | null, returned: number, request: SearchRequest): string | null {
  if (!request.match || returned > 0 || !message?.startsWith("Showing the")) return message;
  return null;
}

function maxarGeneratedAt(): string {
  const date = new Date(maxarIndex.generatedAt);
  if (Number.isNaN(date.getTime())) return "recently";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(date);
}

function landsatPreview(item: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?collection=landsat-c2-l2&item=${encodeURIComponent(item)}&max_size=512&assets=red&assets=green&assets=blue&color_formula=${encodeURIComponent(LANDSAT_FORMULA)}`;
}

function naipPreview(item: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?collection=naip&item=${encodeURIComponent(item)}&max_size=512&assets=image&asset_bidx=${encodeURIComponent("image|1,2,3")}`;
}
