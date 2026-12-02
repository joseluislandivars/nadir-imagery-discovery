import "server-only";

import maxarIndex from "@/data/maxar-events.json";
import { LIMITATIONS, SEARCHABLE_IDS } from "@/lib/catalog";
import { cloudSourcesOnly, passesCloud } from "@/lib/analysis";
import { bandPlan } from "@/lib/bands";
import { AreaError, areaKm2, geometriesIntersect, geometryBBox, geometryContainsPoint } from "@/lib/geo";
import { eventToResult, eventsOverlapping, type MaxarEvent } from "@/lib/maxar";
import { oamOriginalHref, oamRecordFromPayload, oamToResult, type OamRecord } from "@/lib/oam";
import { planetaryCollection, stacItemToResult, type StacAsset, type StacFeature, type StacSourceProfile } from "@/lib/stac";
import { PAGE_SIZE, cursorFromPage, isCountNote, sortDirection, sourceCountNote, type PageCursor } from "@/lib/search-page";
import type { AreaGeometry, BBox, ImageryResult, SearchRequest, SearchResponse, SourceStatus } from "@/lib/types";
import { planetaryTileUrl, sentinel1FalseColorUrl, sentinel1PreviewUrl, sentinelCogTileUrl } from "@/lib/tiles";
import { rtcStretch } from "@/lib/server/radar-stretch";
import { matchAsset } from "@/lib/hls";
import { HLS_UPSCALE_ASSETS, LANDSAT_UPSCALE_ASSETS, SEN2_UPSCALE_ASSETS } from "@/lib/upscale";
import { isSafeItemId, resolvePublicHref } from "@/lib/urls";
import { cachedItem, fetchJson, rememberItem, signPlanetaryComputer, signPlanetaryComputerMany, withUpstream } from "@/lib/server/runtime";
import { sclCloudForHref } from "@/lib/server/scl-cloud";
import { inRangeTotal, sceneInDateRange } from "@/lib/dates";
import { orderedResults } from "@/lib/view-results";

const EARTH_SEARCH = "https://earth-search.aws.element84.com/v1/search";
const PLANETARY_COMPUTER = "https://planetarycomputer.microsoft.com/api/stac/v1/search";
const LANDSAT_FORMULA = "gamma RGB 2.7, saturation 1.5, sigmoidal RGB 15 0.55";
/** HLS stores reflectance as int16. scale_factor is 0.0001 in the file metadata, not a GDAL scale tag, so the renderer leaves the integers raw. */
const HLS_SCALE = 0.0001;
/** Reflectance 0–0.4 is the range the shared color formula is built for. */
const HLS_RESCALE = `0,${Math.round(0.4 / HLS_SCALE)}`;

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
    sourceName: "Sentinel-1 RTC",
    collectionId: "sentinel-1-rtc",
    fallbackResolutionMeters: 10,
    resolutionNote: "10 m terrain-corrected gamma0.",
    showTime: true,
    cloudApplicable: false,
    licenseName: "Copernicus Sentinel Data Legal Notice",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    licenseNote: "Free to use. Please attribute Copernicus Sentinel data.",
    coverageNote: "Radar swath. The footprint is the scene, not a color photo.",
    preview: "tiles",
    downloads: "signed",
    hostLabel: "Planetary Computer",
    fullResolutionNote: "Full resolution is 10 m terrain-corrected gamma0, not a color photo.",
    previewNote: "False-color tiles from 10 m gamma0. This is not the full-resolution download.",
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
  hls: {
    sourceId: "hls",
    providerName: "NASA",
    sourceName: "HLS",
    collectionId: "hls2-s30",
    collectionIds: ["hls2-l30", "hls2-s30"],
    fallbackResolutionMeters: 30,
    resolutionNote: "30 m surface reflectance, harmonized across Landsat and Sentinel-2.",
    showTime: true,
    cloudApplicable: true,
    licenseName: "LP DAAC data policy",
    licenseUrl: "https://lpdaac.usgs.gov/data/data-citation-and-policies/",
    licenseNote: "Free to use. Cite LP DAAC and the HLS project.",
    coverageNote: "Sentinel-2 tile. The scene is HLSL30 or HLSS30 version 2.0.",
    preview: "tiles",
    downloads: "signed",
    hostLabel: "Planetary Computer",
    fullAsset: "B04",
    fullResolutionNote: "There is no single true-color file. The download is the red band. The color on the map is a rendering.",
    previewNote: "Rendered map tiles from the red, green, and blue bands. This is not the full-resolution download.",
    shareAccessNote: "HLS is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.",
  },
  "copernicus-dem": {
    sourceId: "copernicus-dem",
    providerName: "ESA Copernicus",
    sourceName: "Copernicus DEM",
    collectionId: "cop-dem-glo-30",
    fallbackResolutionMeters: 30,
    resolutionNote: "30 m global elevation.",
    showTime: false,
    cloudApplicable: false,
    skipDatetime: true,
    licenseName: "Copernicus license",
    licenseUrl: "https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf",
    licenseNote: "Free to use. Please attribute Copernicus.",
    coverageNote: "One-degree elevation tile. The date is the product date, not a satellite pass.",
    preview: "tiles",
    downloads: "signed",
    hostLabel: "Planetary Computer",
    fullAsset: "data",
    fullResolutionNote: "The GeoTIFF is the elevation model for this one-degree tile.",
    previewNote: "Elevation tiles for this tile. This is not the full-resolution download.",
    shareAccessNote: "Copernicus DEM is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.",
  },
};

const ENDPOINTS: Record<string, string> = {
  "sentinel-2": EARTH_SEARCH,
  "sentinel-1": PLANETARY_COMPUTER,
  landsat: PLANETARY_COMPUTER,
  naip: PLANETARY_COMPUTER,
  hls: PLANETARY_COMPUTER,
  "copernicus-dem": PLANETARY_COMPUTER,
};

type StacPage = {
  features?: StacFeature[];
  numberMatched?: number;
  links?: { rel?: string; href?: string; body?: Record<string, unknown> | null }[];
};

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
        const shown = results.length;
        const matched = hit.status.matched;
        const message = filteredMessage(
          isCountNote(hit.status.message) && matched != null && shown < matched
            ? sourceCountNote(shown, matched, cloudLimited(id, request), !hit.status.more)
            : hit.status.message,
          shown,
          request,
        );
        const more = isCountNote(message) && hit.status.more && (matched == null || shown < matched);
        return {
          id,
          ok: true as const,
          results,
          status: {
            ...hit.status,
            returned: shown,
            message,
            more,
            token: more ? hit.status.token : null,
            nextPage: more ? hit.status.nextPage : null,
          },
        };
      } catch (error) {
        const status: SourceStatus = {
          id,
          status: "error",
          message: error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "[url]").slice(0, 220) : "This catalog failed.",
          matched: null,
          returned: 0,
          more: false,
          token: null,
          nextPage: null,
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
  if (source === "sentinel-1") return sentinel1Preview(item, signal);
  if (source === "maxar-open") return maxarPreview(item, signal);
  if (source === "landsat") return landsatPreview(item);
  if (source === "naip") return naipPreview(item);
  if (source === "hls") return hlsPreview(item);
  if (source === "copernicus-dem") return demPreview(item);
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
  bbox?: BBox | null,
  flat?: boolean,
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
  if (source === "hls" && item && isSafeItemId(item)) return hlsTileUrl(item, z, x, y, flat === true);
  if (source === "copernicus-dem" && item && isSafeItemId(item)) return demTileUrl(item, z, x, y);
  if (source === "sentinel-1" && item && isSafeItemId(item)) {
    return sentinel1FalseColorUrl(item, z, x, y, await rtcStretch(item, bbox ?? null, signal));
  }
  if (source === "maxar-open" && item && isSafeItemId(item)) {
    const href = await maxarVisualHref(item, signal);
    if (!href) throw new AreaError("This scene has no browse image.");
    return sentinelCogTileUrl(href, z, x, y);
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
  const file = stacAsset(feature?.assets, asset);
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
  const payload = await fetchJson<unknown>(
    `https://api.openaerialmap.org/meta/${encodeURIComponent(item)}`,
    { signal, timeoutMs: 15_000 },
  );
  const record = oamRecordFromPayload(payload);
  const href = record ? oamOriginalHref(record) : null;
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
  let body = stacBody(profile, request);
  let results: ImageryResult[] = [];
  let page: StacPage | null = null;
  let requestedPage = request.page ?? 1;
  let cursor: PageCursor = { token: null, page: null };
  let seenCursor = "";
  let droppedOutside = 0;
  for (let guard = 0; results.length < PAGE_SIZE && guard < 4; guard += 1) {
    page = await stacSearch(endpoint, body, signal);
    for (const feature of page.features ?? []) rememberItem(`${id}:${feature.id}`, feature);
    const received = page.features?.length ?? 0;
    let batch = (page.features ?? [])
      .map((feature) => stacItemToResult(profile, feature))
      .filter((result): result is ImageryResult => result != null);
    if (!profile.skipDatetime) {
      const dated = batch.filter((result) => sceneInDateRange(result, request.from, request.to));
      droppedOutside += batch.length - dated.length;
      batch = dated;
    }
    if (id === "sentinel-2") batch = await applySentinelAoiCloud(batch, request, signal);
    if (request.cloudCoverMax != null) {
      batch = batch.filter((result) => passesCloud(result, request.cloudCoverMax as number, null, result.areaCloudCover));
    }
    const seen = new Set(results.map((result) => result.id));
    for (const result of batch) {
      if (!seen.has(result.id)) results.push(result);
    }
    const matchedNow = typeof page.numberMatched === "number" ? page.numberMatched : null;
    cursor = cursorFromPage(page.links, received, matchedNow, requestedPage);
    const marker = `${cursor.token ?? ""}|${cursor.page ?? ""}`;
    const continues = (cursor.token != null || cursor.page != null) && marker !== seenCursor && received > 0;
    if (results.length >= PAGE_SIZE || !continues) break;
    seenCursor = marker;
    requestedPage = cursor.page ?? requestedPage + 1;
    const next = nextSearchBody(body, cursor);
    if (!next) break;
    body = next;
  }
  results = orderedResults(results, request.sort ?? "newest");
  const matched = inRangeTotal(page && typeof page.numberMatched === "number" ? page.numberMatched : null, droppedOutside);
  const catalogMore = (cursor.token != null || cursor.page != null) && (matched == null || results.length < matched);
  return {
    results,
    status: {
      id,
      status: "ok",
      matched,
      returned: results.length,
      more: catalogMore,
      token: cursor.token,
      nextPage: cursor.page,
      message:
        matched != null && matched > results.length
          ? sourceCountNote(results.length, matched, cloudLimited(id, request), !catalogMore)
          : null,
    },
  };
}

function nextSearchBody(body: Record<string, unknown>, cursor: PageCursor): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...body };
  if (cursor.token) {
    next.token = cursor.token;
    delete next.page;
    return next;
  }
  if (cursor.page) {
    next.page = cursor.page;
    delete next.token;
    return next;
  }
  return null;
}

async function applySentinelAoiCloud(results: ImageryResult[], request: SearchRequest, signal?: AbortSignal): Promise<ImageryResult[]> {
  const out = new Array<ImageryResult>(results.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < results.length) {
      const index = cursor;
      cursor += 1;
      const result = results[index];
      if (!result) continue;
      const cloud = await sentinelSceneCloud(result, request, signal);
      out[index] = cloud == null ? result : { ...result, areaCloudCover: cloud };
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, results.length) }, () => worker()));
  return out.filter((result): result is ImageryResult => result != null);
}

async function sentinelSceneCloud(result: ImageryResult, request: SearchRequest, signal?: AbortSignal): Promise<number | null> {
  try {
    const feature = await sceneFeature("sentinel-2", result.itemId, signal);
    const href = await readableAsset("sentinel-2", bandPlan("sentinel-2", feature?.assets)?.maskHref ?? undefined, signal);
    if (!href) return null;
    return await sclCloudForHref(result.itemId, href, request.geometry, signal);
  } catch {
    return null;
  }
}

function stacBody(profile: StacSourceProfile, request: SearchRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    collections: profile.collectionIds ?? [profile.collectionId],
    intersects: request.geometry,
    limit: 12,
    sortby: [{ field: "properties.datetime", direction: sortDirection(request.sort) }],
  };
  if (request.token) body.token = request.token;
  else if (request.page && request.page > 1) body.page = request.page;
  if (!profile.skipDatetime) body.datetime = `${request.from}T00:00:00Z/${request.to}T23:59:59Z`;
  return body;
}

async function stacSearch(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<StacPage> {
  try {
    return await postStac(endpoint, body, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    const fallback: Record<string, unknown> = { ...body, bbox: geometryBBox(body.intersects as AreaGeometry) };
    delete fallback.intersects;
    try {
      return await postStac(endpoint, fallback, signal);
    } catch (second) {
      if (signal?.aborted) throw second;
      delete fallback.sortby;
      return postStac(endpoint, fallback, signal);
    }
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
    postStac(endpoint, { collections: profile.collectionIds ?? [profile.collectionId], ids: [item], limit: 1 }, signal),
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
      more: false,
      token: null,
      nextPage: null,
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
      more: false,
      token: null,
      nextPage: null,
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

function cloudLimited(sourceId: string, request: SearchRequest): boolean {
  return cloudSourcesOnly(sourceId) && request.cloudCoverMax != null && request.cloudCoverMax < 100;
}

function filteredMessage(message: string | null, returned: number, request: SearchRequest): string | null {
  if (!request.match || returned > 0 || !isCountNote(message)) return message;
  return null;
}

const maxarVisualCache = new Map<string, { href: string | null; at: number }>();

async function sentinel1Preview(item: string, signal?: AbortSignal): Promise<string> {
  if (!isSafeItemId(item)) throw new AreaError("That scene id is not valid.");
  const feature = await loadStacItem("sentinel-1", item, signal);
  const box = feature?.bbox;
  const bbox = Array.isArray(box) && box.length >= 4 ? ([box[0], box[1], box[2], box[3]] as BBox) : null;
  return sentinel1PreviewUrl(item, await rtcStretch(item, bbox, signal));
}

async function maxarPreview(item: string, signal?: AbortSignal): Promise<string> {
  if (!isSafeItemId(item)) throw new AreaError("That scene id is not valid.");
  const href = await maxarVisualHref(item, signal);
  if (!href) throw new AreaError("This scene has no browse image.");
  const params = new URLSearchParams({ url: href, max_size: "512" });
  return `https://titiler.xyz/cog/preview.png?${params.toString()}`;
}

async function maxarVisualHref(eventId: string, signal?: AbortSignal): Promise<string | null> {
  const cached = maxarVisualCache.get(eventId);
  if (cached && Date.now() - cached.at < 600_000) return cached.href;
  const event = maxarEvents().find((entry) => entry.id === eventId);
  const save = (href: string | null) => {
    maxarVisualCache.set(eventId, { href, at: Date.now() });
    return href;
  };
  if (!event) return save(null);
  try {
    const collection = await fetchJson<{ links?: { rel?: string; href?: string }[] }>(event.collectionUrl, { signal });
    const child = collection.links?.find((link) => link.rel === "child" && link.href);
    if (!child?.href) return save(null);
    const childUrl = new URL(child.href, event.collectionUrl).href;
    const acquisition = await fetchJson<{ links?: { rel?: string; href?: string }[] }>(childUrl, { signal });
    const itemLink = acquisition.links?.find((link) => link.rel === "item" && link.href);
    if (!itemLink?.href) return save(null);
    const itemUrl = new URL(itemLink.href, childUrl).href;
    const item = await fetchJson<{ assets?: Record<string, { href?: string }> }>(itemUrl, { signal });
    const visual = item.assets?.visual?.href;
    if (!visual) return save(null);
    const href = new URL(visual, itemUrl).href;
    if (!href.startsWith("https://maxar-opendata.s3.amazonaws.com/")) return save(null);
    return save(href);
  } catch {
    return save(null);
  }
}

function maxarGeneratedAt(): string {
  const date = new Date(maxarIndex.generatedAt);
  if (Number.isNaN(date.getTime())) return "recently";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(date);
}

function landsatPreview(item: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?collection=landsat-c2-l2&item=${encodeURIComponent(item)}&max_size=512&assets=red&assets=green&assets=blue&color_formula=${encodeURIComponent(LANDSAT_FORMULA)}`;
}

export async function sceneFeature(source: string, item: string, signal?: AbortSignal): Promise<StacFeature | null> {
  if (!PROFILES[source] || !isSafeItemId(item)) return null;
  return loadStacItem(source, item, signal);
}

export async function upscaleInputs(
  source: string,
  item: string,
  signal?: AbortSignal,
): Promise<{ files: { href: string; samples: number[] }[] } | null> {
  if (!isSafeItemId(item)) return null;
  const names =
    source === "sentinel-2" ? SEN2_UPSCALE_ASSETS : source === "hls" ? HLS_UPSCALE_ASSETS : source === "landsat" ? LANDSAT_UPSCALE_ASSETS : null;
  if (!names) return null;
  const feature = await sceneFeature(source, item, signal);
  if (!feature?.assets) return null;
  const unsigned = names.map((name) => stacAsset(feature.assets, name)?.href ?? null);
  if (unsigned.some((href) => !href)) return null;
  const hrefs = unsigned as string[];
  if (PROFILES[source]?.downloads === "signed") {
    const signed = await signPlanetaryComputerMany(hrefs, signal);
    return { files: signed.map((href) => ({ href, samples: [0] })) };
  }
  const files: { href: string; samples: number[] }[] = [];
  for (const href of hrefs) {
    const readable = await readableAsset(source, href, signal);
    if (!readable) return null;
    files.push({ href: readable, samples: [0] });
  }
  return { files };
}

export async function signedAsset(source: string, item: string, name: string, signal?: AbortSignal): Promise<string | null> {
  const feature = await sceneFeature(source, item, signal);
  return readableAsset(source, stacAsset(feature?.assets, name)?.href, signal);
}

export async function itemProperties(source: string, item: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const feature = await sceneFeature(source, item, signal);
  return feature?.properties ?? {};
}

export async function sentinel1GrdHref(item: string, polarization: "vv" | "vh", signal?: AbortSignal): Promise<string | null> {
  const ids = [item.replace(/_rtc$/i, ""), item].filter((id, index, all) => Boolean(id) && all.indexOf(id) === index);
  for (const id of ids) {
    if (!isSafeItemId(id)) continue;
    try {
      const feature = await fetchJson<StacFeature>(`https://earth-search.aws.element84.com/v1/collections/sentinel-1-grd/items/${encodeURIComponent(id)}`, { signal });
      const href = resolvePublicHref(stacAsset(feature.assets, polarization)?.href);
      if (href) return href;
    } catch {
      continue;
    }
  }
  return null;
}

export async function readableAsset(source: string, href: string | undefined, signal?: AbortSignal): Promise<string | null> {
  const profile = PROFILES[source];
  if (!profile || !href) return null;
  if (profile.downloads === "public") return resolvePublicHref(href);
  if (!href.startsWith("https://")) return null;
  return signPlanetaryComputer(href, signal);
}

function naipPreview(item: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?collection=naip&item=${encodeURIComponent(item)}&max_size=512&assets=image&asset_bidx=${encodeURIComponent("image|1,2,3")}`;
}

function hlsPreview(item: string): string {
  const collection = planetaryCollection(PROFILES.hls!, item);
  const params = hlsRenderParams();
  params.set("collection", collection);
  params.set("item", item);
  params.set("max_size", "512");
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?${params.toString()}`;
}

function hlsRenderParams(): URLSearchParams {
  const params = new URLSearchParams();
  params.append("assets", "B04");
  params.append("assets", "B03");
  params.append("assets", "B02");
  params.append("rescale", HLS_RESCALE);
  params.append("rescale", HLS_RESCALE);
  params.append("rescale", HLS_RESCALE);
  params.set("nodata", "-9999");
  params.set("color_formula", LANDSAT_FORMULA);
  params.set("format", "png");
  return params;
}

function hlsTileUrl(item: string, z: number, x: number, y: number, flat: boolean): string {
  const collection = planetaryCollection(PROFILES.hls!, item);
  const params = hlsRenderParams();
  if (flat) params.set("format", "jpeg");
  params.set("collection", collection);
  params.set("item", item);
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/${z}/${x}/${y}@1x?${params.toString()}`;
}

function demPreview(item: string): string {
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/preview.png?collection=cop-dem-glo-30&item=${encodeURIComponent(item)}&max_size=512&assets=data&colormap_name=terrain&rescale=-1000,4000`;
}

function demTileUrl(item: string, z: number, x: number, y: number): string {
  const params = new URLSearchParams({
    assets: "data",
    colormap_name: "terrain",
    rescale: "-1000,4000",
  });
  return `https://planetarycomputer.microsoft.com/api/data/v1/collections/cop-dem-glo-30/items/${encodeURIComponent(item)}/tiles/WebMercatorQuad/${z}/${x}/${y}@1x?${params.toString()}`;
}

function stacAsset(assets: Record<string, StacAsset> | undefined, name: string): StacAsset | undefined {
  return matchAsset(assets, name);
}
