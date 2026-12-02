import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { buildCommercialCards } from "@/lib/commercial";
import { fromGeoJSONText, fromKmlText, parseAreaFile } from "@/lib/files";
import { TRY_CITIES, pickTryCity } from "@/lib/cities";
import { inRangeTotal, sceneInDateRange } from "@/lib/dates";
import { areaChipLabel, defaultDateRange, formatAreaKm2, formatPointLabel, formatResolutionMeters } from "@/lib/format";
import { attachmentFilename, contentDisposition, isAllowedDownloadUrl, openAllowedDownload } from "@/lib/download";
import { CATALOGS } from "@/lib/catalog";
import { AreaError, areaKm2, bboxPolygon, boxAround, coveragePercent, geometriesIntersect, geometryBBox, geometryContainsPoint, interpretQuery, pointSearchGeometry, validateAndCleanGeometry } from "@/lib/geo";
import { eventToResult, eventsOverlapping, type MaxarEvent } from "@/lib/maxar";
import { oamOriginalHref, oamRecordFromPayload, oamToResult } from "@/lib/oam";
import { photonToPlace } from "@/lib/photon";
import { readShare, writeShare } from "@/lib/share";
import { stacItemToResult, type StacFeature, type StacSourceProfile } from "@/lib/stac";
import type { BBox } from "@/lib/types";
import { isSafeHttpsUrl, parseTileIndex, resolvePublicHref } from "@/lib/urls";
import { platformClientAddress } from "@/lib/client-address";
import { LOCATION_MAX_AGE_MS, LOCATION_TIMEOUT_MS, locationFailureMessage, requestDeviceLocation } from "@/lib/locate";
import { fullFileHref, nativeTileZoom, sentinelCogTileUrl } from "@/lib/tiles";
import { sceneAccountLink } from "@/lib/portals";
import { mapFootprints, orderedResults, visibleScenes } from "@/lib/view-results";

const sf = boxAround(-122.4194, 37.7749, 8);

describe("coordinates and area limits", () => {
  it("reads latitude first, including hemisphere letters", () => {
    expect(interpretQuery("37.7749, -122.4194")).toEqual({ type: "coordinates", lat: 37.7749, lng: -122.4194 });
    expect(interpretQuery("37.7749 N, 122.4194 W")).toMatchObject({ type: "coordinates", lat: 37.7749, lng: -122.4194 });
    expect(interpretQuery("hello")).toEqual({ type: "text" });
    expect(interpretQuery("95, 10").type).toBe("invalid-coordinates");
    expect(interpretQuery("37.7, 200").type).toBe("invalid-coordinates");
  });

  it("rejects areas outside the search limits", () => {
    expect(areaKm2(sf)).toBeGreaterThan(100);
    expect(areaKm2(sf)).toBeLessThan(400);
    expect(validateAndCleanGeometry(sf).type).toBe("Polygon");
    expect(() =>
      validateAndCleanGeometry(bboxPolygon([-130, 20, 70, 55])),
    ).toThrow(AreaError);
    const tiny = bboxPolygon([-122.4194, 37.7749, -122.41935, 37.77495]);
    expect(areaKm2(tiny)).toBeLessThan(0.01);
    expect(validateAndCleanGeometry(tiny).type).toBe("Polygon");
  });

  it("keeps a multipolygon of tiny plots instead of one box", () => {
    const plots = plotGrid(36, -97.5611, 27.7786);
    const geometry = validateAndCleanGeometry({ type: "MultiPolygon", coordinates: plots });
    expect(geometry.type).toBe("MultiPolygon");
    if (geometry.type !== "MultiPolygon") return;
    expect(geometry.coordinates).toHaveLength(36);
    expect(areaKm2(geometry)).toBeGreaterThan(0);
    expect(areaKm2(geometry)).toBeLessThan(0.01);
    const whole = geometryBBox(geometry);
    const one = geometryBBox({ type: "Polygon", coordinates: geometry.coordinates[0]! });
    expect(one[2] - one[0]).toBeLessThan((whole[2] - whole[0]) / 2);
    const covering = bboxPolygon(one);
    expect(geometriesIntersect(geometry, covering)).toBe(true);
    expect(geometriesIntersect(geometry, boxAround(-122.4, 37.7, 1))).toBe(false);
    expect(coveragePercent(geometry, covering)).toBeGreaterThan(0);
    expect(coveragePercent(geometry, covering)).toBeLessThan(20);
    expect(coveragePercent(geometry, bboxPolygon(whole))).toBeGreaterThan(90);
  });
});

describe("resolution and dates", () => {
  it("formats every resolution in meters", () => {
    expect(formatResolutionMeters(0.6)).toBe("0.60 m");
    expect(formatResolutionMeters(10)).toBe("10 m");
    expect(formatResolutionMeters(30.4)).toBe("30.4 m");
    expect(formatResolutionMeters(null)).toBe("Not provided");
  });

  it("writes a searched point as signed decimal degrees", () => {
    expect(formatPointLabel(27.7742, -97.5131)).toBe("27.7742, -97.5131");
    expect(formatPointLabel(-17.7253, -63.1608)).toBe("-17.7253, -63.1608");
    expect(formatAreaKm2(0.00124)).toBe("1,240 m²");
    expect(formatAreaKm2(0.009999)).toBe("9,999 m²");
    expect(formatAreaKm2(0.01)).toBe("1.00 ha");
    expect(formatAreaKm2(0.1245)).toBe("12.45 ha");
    expect(formatAreaKm2(0.999999)).toBe("100.00 ha");
    expect(formatAreaKm2(1)).toBe("1.000 km²");
    expect(formatAreaKm2(1.234)).toBe("1.234 km²");
    expect(formatAreaKm2(12.5)).toBe("12.50 km²");
    expect(new Set(TRY_CITIES.map((city) => city.name)).size).toBe(TRY_CITIES.length);
    expect(TRY_CITIES.map((city) => city.name)).toEqual(expect.arrayContaining(["San Francisco", "Tokyo", "Santa Cruz de la Sierra"]));
    for (const city of TRY_CITIES) {
      expect(city.lat).toBeGreaterThanOrEqual(-60);
      expect(city.lat).toBeLessThanOrEqual(70);
      expect(city.lng).toBeGreaterThanOrEqual(-180);
      expect(city.lng).toBeLessThanOrEqual(180);
    }
    expect(TRY_CITIES).toContainEqual(pickTryCity(() => 0));
    expect(pickTryCity(() => 0.999)).toBe(TRY_CITIES.at(-1));
    expect(areaChipLabel("point", "27.7742, -97.5131", "258 km²")).toBe("27.7742, -97.5131");
    expect(areaChipLabel("area", "Map view", "258 km²")).toBe("Map view · 258 km²");
  });

  it("defaults to a three-year window", () => {
    const range = defaultDateRange(new Date("2026-11-30T12:00:00Z"));
    expect(range).toEqual({ from: "2023-11-30", to: "2026-11-30" });
  });
});

describe("share links", () => {
  it("round-trips a rectangle, filters, and a scene", () => {
    const written = writeShare({
      lat: 37.7749,
      lng: -122.4194,
      zoom: 12,
      geometry: sf,
      from: "2024-01-01",
      to: "2026-11-30",
      cloud: 40,
      access: "free",
      item: "sentinel-2:S2A_T10SEG_20261111T185817_L2A",
      basemap: "streets",
    });
    const read = readShare(written.path);
    expect(written.geometrySimplified).toBe(false);
    expect(read?.access).toBe("free");
    expect(read?.item).toBe("sentinel-2:S2A_T10SEG_20261111T185817_L2A");
    expect(read?.basemap).toBe("streets");
    const bare = writeShare({ lat: 37.77, lng: -122.42, zoom: 12, geometry: sf, basemap: "none" });
    expect(readShare(bare.path)?.basemap).toBe("none");
    expect(read?.cloud).toBe(40);
    expect(read?.geometry?.type).toBe("Polygon");
    expect(read?.match).toBe("area");
    const point = writeShare({
      lat: 27.67,
      lng: -97.75,
      zoom: 14,
      geometry: pointSearchGeometry(-97.75, 27.67),
      match: "point",
      point: [-97.75, 27.67],
    });
    const restored = readShare(point.path);
    expect(restored?.match).toBe("point");
    expect(restored?.point).toEqual([-97.75, 27.67]);
    expect(decodeURIComponent(point.path)).toContain("point=27.67000,-97.75000");
  });

  it("shortens a polygon that would make a huge link", () => {
    const ring = Array.from({ length: 400 }, (_, index) => {
      const lng = -122.5 + (index % 20) * 0.01;
      const lat = 37.7 + Math.floor(index / 20) * 0.01;
      return [lng, lat] as [number, number];
    });
    ring.push(ring[0]!);
    const written = writeShare({
      lat: 37.7,
      lng: -122.5,
      zoom: 10,
      geometry: { type: "Polygon", coordinates: [ring] },
    });
    expect(written.geometrySimplified).toBe(true);
    expect(written.path).toContain("simplified=1");
    expect(readShare(written.path)?.geometrySimplified).toBe(true);
  });

  it("restores a none basemap together with the bbox, dates, and point", () => {
    const restored = readShare(
      "/?lat=27.67134&lng=-97.38903&z=15.00&bbox=-97.39503%2C27.66944%2C-97.39098%2C27.67305&from=2021-12-01&to=2026-12-01&cloud=0&base=none&point=27.67124%2C-97.39300",
    );
    expect(restored?.basemap).toBe("none");
    expect(restored?.zoom).toBe(15);
    expect(restored?.lat).toBeCloseTo(27.67134);
    expect(restored?.lng).toBeCloseTo(-97.38903);
    expect(restored?.from).toBe("2021-12-01");
    expect(restored?.to).toBe("2026-12-01");
    expect(restored?.cloud).toBe(0);
    expect(restored?.point).toEqual([-97.393, 27.67124]);
    expect(restored?.geometry?.type).toBe("Polygon");
    expect(restored?.geometry && geometryBBox(restored.geometry)).toEqual([-97.39503, 27.66944, -97.39098, 27.67305]);
  });
});

describe("catalog normalization", () => {
  const profile: StacSourceProfile = {
    sourceId: "sentinel-2",
    providerName: "ESA Copernicus",
    sourceName: "Sentinel-2 Collection 1 Level-2A",
    collectionId: "sentinel-2-c1-l2a",
    fallbackResolutionMeters: 10,
    resolutionNote: "10 m true color.",
    showTime: true,
    cloudApplicable: true,
    licenseName: "Copernicus Sentinel Data Legal Notice",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    licenseNote: "Free to use.",
    coverageNote: "100 km tile.",
    preview: "thumbnail",
    downloads: "public",
    hostLabel: "AWS",
    fullResolutionNote: "The GeoTIFF is the full-resolution image.",
    previewNote: "Browse JPEG fitted to the bounding box.",
    shareAccessNote: "Public catalog.",
  };

  it("turns a STAC item into a free scene with a browse preview", () => {
    const feature: StacFeature = {
      id: "S2A_T10SEG_20261111T185817_L2A",
      bbox: [-122.5, 37.5, -121.5, 38.5],
      geometry: bboxPolygon([-122.5, 37.5, -121.5, 38.5]),
      properties: { datetime: "2026-11-11T18:58:17Z", gsd: 10, "eo:cloud_cover": 3.76, platform: "sentinel-2a" },
      assets: {
        thumbnail: {
          href: "https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/example/L2A_PVI.jpg",
          type: "image/jpeg",
        },
        visual: {
          href: "https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/example/TCI.tif",
          type: "image/tiff",
        },
        red: {
          href: "https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/example/B04.tif",
          type: "image/tiff",
          "file:size": 187_000_000,
        },
      },
    };
    const result = stacItemToResult(profile, feature);
    expect(result?.priceKind).toBe("free");
    expect(result?.resolutionLabel).toBe("10 m");
    expect(result?.cloudCover).toBe(3.76);
    expect(result?.preview.type).toBe("tiles");
    if (result?.preview.type === "tiles") {
      expect(result.preview.pathTemplate).toContain("source=sentinel-2");
      expect(result.preview.fallbackPath).toContain("/api/imagery/preview");
      expect(result.preview.tileSize).toBe(256);
      expect(result.preview.maxZoom).toBeGreaterThanOrEqual(14);
    }
    expect(result?.assets.find((asset) => asset.id === "visual")?.href).toContain("TCI.tif");
    expect(result?.assets.filter((asset) => asset.role === "full").map((asset) => asset.id)).toEqual(["visual"]);
    expect(fullFileHref(result?.assets ?? [])).toContain("/api/download");
    expect(fullFileHref(result?.assets ?? [])).toContain("asset=visual");
    expect(result?.licenseName).toBe("Copernicus Sentinel Data Legal Notice");
    expect(result?.needsOwnAccount).toBe(false);
    expect(result?.extras.find((row) => row.label === "File type")?.value).toBe("GeoTIFF");
  });

  it("keeps one HLS band download and a Copernicus DEM tile", () => {
    const hls = stacItemToResult(
      { ...profile, sourceId: "hls", sourceName: "HLS", collectionId: "hls2-s30", fallbackResolutionMeters: 30, downloads: "signed", hostLabel: "Planetary Computer", preview: "tiles", fullAsset: "B04" },
      {
        id: "HLS.S30.T10SEG.2024169T184919.v2.0",
        bbox: [-123, 36.95, -121.75, 37.95],
        properties: { datetime: "2024-06-17T19:04:12Z", "eo:cloud_cover": 7 },
        assets: {
          B04: { href: "https://hls2euwest.blob.core.windows.net/hls2/B04.tif", type: "image/tiff" },
          B03: { href: "https://hls2euwest.blob.core.windows.net/hls2/B03.tif", type: "image/tiff" },
        },
      },
    );
    expect(hls?.cloudCover).toBe(7);
    expect(hls?.resolutionMeters).toBe(30);
    expect(hls?.preview.type).toBe("tiles");
    expect(fullFileHref(hls?.assets ?? [])).toContain("asset=b04");
    expect(hls?.externalUrl).toContain("/collections/hls2-s30/items/");
    const dem = stacItemToResult(
      {
        ...profile,
        sourceId: "copernicus-dem",
        sourceName: "Copernicus DEM",
        collectionId: "cop-dem-glo-30",
        cloudApplicable: false,
        showTime: false,
        downloads: "signed",
        preview: "tiles",
        fullAsset: "data",
        fallbackResolutionMeters: 30,
      },
      {
        id: "Copernicus_DSM_COG_10_N37_00_W123_00_DEM",
        bbox: [-123, 37, -122, 38],
        properties: { datetime: "2021-04-22T00:00:00Z", gsd: 30 },
        assets: { data: { href: "https://elevationeuwest.blob.core.windows.net/copernicus-dem/tile.tif", type: "image/tiff" } },
      },
    );
    expect(dem?.cloudLabel).toBe("Not applicable");
    expect(dem?.resolutionLabel).toBe("30 m");
    expect(dem?.acquiredLabel).toContain("2021");
    expect(dem?.preview.type).toBe("tiles");
    expect(fullFileHref(dem?.assets ?? [])).toContain("asset=data");
  });

  it("reads NAIP tile metadata and Sentinel-1 radar rows", () => {
    const naip = stacItemToResult(
      { ...profile, sourceId: "naip", providerName: "USDA", sourceName: "NAIP", collectionId: "naip", cloudApplicable: false },
      {
        id: "tx_m_2709721_se_14_060_20241010",
        bbox: [-97.44, 27.62, -97.37, 27.69],
        properties: {
          datetime: "2024-10-10T00:00:00Z",
          gsd: 0.6,
          "naip:state": "tx",
          "proj:code": "EPSG:26914",
          "proj:centroid": { lat: 27.65624, lon: -97.40623 },
          "proj:bbox": [653880, 3056436, 660540, 3063840],
          "proj:shape": [12340, 11100],
          providers: [{ name: "USDA Farm Service Agency", roles: ["producer", "licensor"] }],
        },
        assets: {
          image: {
            href: "https://naipeuwest.blob.core.windows.net/naip/example.tif",
            type: "image/tiff; application=geotiff; profile=cloud-optimized",
            "eo:bands": [
              { name: "Red", common_name: "red" },
              { name: "Green", common_name: "green" },
              { name: "Blue", common_name: "blue" },
              { name: "NIR", common_name: "nir", description: "near-infrared" },
            ],
          },
        },
      },
    );
    const rows = Object.fromEntries((naip?.extras ?? []).map((row) => [row.label, row.value]));
    expect(rows.Bands).toBe("Red, Green, Blue, Near-infrared");
    expect(rows.State).toBe("Texas");
    expect(rows["Tile ID"]).toBe("2709721, SE quarter");
    expect(rows.Center).toBe("27.65624, -97.40623");
    expect(rows["Size on the ground"]).toBe("6.66 km × 7.40 km (49.31 km²)");
    expect(rows["Image size"]).toBe("11,100 × 12,340");
    expect(rows.Projection).toBe("NAD83 / UTM zone 14N (EPSG:26914)");
    expect(rows["File type"]).toBe("Cloud-optimized GeoTIFF");
    expect(rows.Producer).toBe("USDA Farm Service Agency");

    const radar = stacItemToResult(
      { ...profile, sourceId: "sentinel-1", sourceName: "Sentinel-1", cloudApplicable: false },
      {
        id: "S1A_IW_20241010T120000",
        properties: {
          datetime: "2024-10-10T12:00:00Z",
          platform: "sentinel-1a",
          "sar:instrument_mode": "IW",
          "sar:polarizations": ["VV", "VH"],
        },
        assets: {
          vv: { href: "https://sentinel-s1-l1c.s3.amazonaws.com/vv.tif", type: "image/tiff; application=geotiff" },
          vh: { href: "https://sentinel-s1-l1c.s3.amazonaws.com/vh.tif", type: "image/tiff; application=geotiff" },
        },
      },
    );
    expect(radar?.extras.map((row) => row.label)).toEqual(["File type", "Platform", "Radar mode", "Polarizations"]);
    expect(radar?.extras.find((row) => row.label === "Polarizations")?.value).toBe("VV, VH");
    expect(radar?.assets.filter((asset) => asset.role === "full").map((asset) => asset.id)).toEqual(["vv"]);
    expect(fullFileHref(radar?.assets ?? [])).toContain("asset=vv");
  });

  it("keeps paid catalogs as quotes and official portals as account links", () => {
    const cards = buildCommercialCards({
      center: [-122.4194, 37.7749],
      zoom: 12.24,
      from: "2024-01-01",
      to: "2026-11-30",
      geometry: sf,
    });
    const quotes = cards.filter((card) => card.priceKind === "quote");
    const accounts = cards.filter((card) => card.priceLabel === "Free account");
    expect(quotes.map((card) => card.id).sort()).toEqual(["airbus", "maxar", "planet", "skysat"]);
    expect(accounts.map((card) => card.id).sort()).toEqual(["copernicus-dataspace", "usgs-earthexplorer"]);
    for (const card of cards) {
      expect(card.catalogLink).toBe(true);
      expect(card.needsOwnAccount).toBe(true);
      expect(card.preview).toEqual({ type: "none", reason: "This portal was not searched, so there is no scene to preview." });
      expect(card.assets).toEqual([]);
    }
    for (const card of quotes) expect(card.priceLabel).toBe("Quote required");
    const copernicus = decodeURIComponent(accounts.find((card) => card.id === "copernicus-dataspace")?.externalUrl ?? "");
    expect(copernicus).toContain("lat=37.77490");
    expect(copernicus).toContain("lng=-122.41940");
    expect(copernicus).toContain("datasetId=S2_L2A_CDAS");
    expect(copernicus).not.toContain("fromTime=");
    const usgs = decodeURIComponent(accounts.find((card) => card.id === "usgs-earthexplorer")?.externalUrl ?? "");
    expect(usgs).toContain("https://earthexplorer.usgs.gov/criteria/node=EE");
    expect(usgs).not.toContain("/criteria?");
    expect(usgs).toContain("dataset_name=landsat_ot_c2_l2");
    expect(usgs).toContain("[[37.70255,-122.51032],[37.70255,-122.32848],[37.84725,-122.32848],[37.84725,-122.51032],[37.70255,-122.51032]]");
    const planet = quotes.find((card) => card.id === "planet")?.externalUrl ?? "";
    const decoded = decodeURIComponent(planet);
    expect(planet.startsWith("https://www.planet.com/explorer/#/")).toBe(true);
    expect(decoded).toContain("center/-122.419,37.775");
    expect(decoded).toContain("zoom/12.24");
    expect(decoded).toContain("dates/2024-01-01T00:00:00.000Z..2026-11-30T23:59:59.999Z");
    expect(decoded).toContain("types/PSScene");
    expect(decoded).toContain("geometry/POLYGON");
    const skysat = decodeURIComponent(quotes.find((card) => card.id === "skysat")?.externalUrl ?? "");
    expect(skysat).toContain("types/SkySatCollect,SkySatScene");
    expect(quotes.find((card) => card.id === "maxar")?.externalUrl).toBe("https://xpress.maxar.com/");
    expect(quotes.find((card) => card.id === "airbus")?.externalUrl).toBe("https://data.oneatlas.airbus.com/");

    const dated = buildCommercialCards({
      center: [-97.781, 27.656],
      zoom: 12,
      from: "2024-10-01",
      to: "2024-10-10",
    });
    const datedCopernicus = decodeURIComponent(dated.find((card) => card.id === "copernicus-dataspace")?.externalUrl ?? "");
    expect(datedCopernicus).toContain("fromTime=2024-10-01T00:00:00.000Z");
    expect(datedCopernicus).toContain("toTime=2024-10-10T23:59:59.999Z");
    expect(datedCopernicus).toContain("dateMode=TIME+RANGE");
  });

  it("links a Sentinel or Landsat scene to the provider at that scene", () => {
    const sentinel = sceneAccountLink(scene("s2", { resolutionMeters: 10, cloudCover: 4, acquiredAt: "2024-10-10T18:22:00Z" }));
    const sentinelUrl = decodeURIComponent(sentinel?.href ?? "");
    expect(sentinel?.label).toBe("Copernicus");
    expect(sentinelUrl).toContain("datasetId=S2_L2A_CDAS");
    expect(sentinelUrl).toContain("dateMode=SINGLE");
    expect(sentinelUrl).toContain("fromTime=2024-10-10T00:00:00.000Z");
    const radar = sceneAccountLink({
      ...scene("s1", { resolutionMeters: 20, cloudCover: null, acquiredAt: "2024-10-10T18:22:00Z" }),
      sourceId: "sentinel-1",
    });
    expect(decodeURIComponent(radar?.href ?? "")).toContain("datasetId=S1_CDAS_IW_VVVH");
    const landsat = sceneAccountLink({
      ...scene("ls", { resolutionMeters: 30, cloudCover: 8, acquiredAt: "2024-10-10T18:22:00Z" }),
      sourceId: "landsat",
    });
    expect(landsat?.label).toBe("EarthExplorer");
    expect(decodeURIComponent(landsat?.href ?? "")).toContain("dataset_name=landsat_ot_c2_l2");
    const naip = sceneAccountLink({
      ...scene("naip", { resolutionMeters: 0.6, cloudCover: null, acquiredAt: "2024-10-10T00:00:00Z" }),
      sourceId: "naip",
    });
    expect(naip?.label).toBe("EarthExplorer");
    expect(decodeURIComponent(naip?.href ?? "")).toContain("dataset_name=naip");
    const aerial = sceneAccountLink({
      ...scene("oam", { resolutionMeters: 0.08, cloudCover: null, acquiredAt: "2024-10-10T00:00:00Z" }),
      sourceId: "aerial",
      bbox: [-63.16237, -17.72636, -63.15929, -17.72424],
    });
    expect(aerial?.label).toBe("OpenAerialMap");
    expect(aerial?.href).toContain("https://imagery.hotosm.org/browse?");
    expect(aerial?.href).toContain("lat=-17.72530");
    expect(aerial?.href).toContain("lon=-63.16083");
    expect(aerial?.href).not.toContain("selected_id");
    const selected = sceneAccountLink({
      ...scene("oam", { resolutionMeters: 0.08, cloudCover: null, acquiredAt: "2024-10-10T00:00:00Z" }),
      sourceId: "aerial",
      itemId: "676e2c29a57d08000148d1c6",
      bbox: [-74.043735, 4.761916, -74.041798, 4.763581],
    });
    expect(selected?.href).toContain("selected_id=676e2c29a57d08000148d1c6");
    expect(selected?.href).toContain("lat=4.76275");
  });

  it("sorts unknown resolution and cloud after measured scenes", () => {
    const sharp = scene("a", { resolutionMeters: 0.6, cloudCover: 40, acquiredAt: "2024-01-01T00:00:00Z" });
    const unknown = scene("b", { resolutionMeters: null, cloudCover: null, acquiredAt: "2026-01-01T00:00:00Z" });
    const coarse = scene("c", { resolutionMeters: 30, cloudCover: 2, acquiredAt: "2025-01-01T00:00:00Z" });
    expect(visibleScenes([unknown, coarse, sharp], "all", null, "sharpest").map((item) => item.id)).toEqual(["a", "c", "b"]);
    expect(visibleScenes([unknown, coarse, sharp], "all", null, "clearest").map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(visibleScenes([unknown, coarse, sharp], "all", null, "oldest").map((item) => item.id)).toEqual(["a", "c", "b"]);
    expect(visibleScenes([unknown, coarse, sharp], "all", null, "newest").map((item) => item.id)).toEqual(["b", "c", "a"]);
    expect(visibleScenes([sharp], "paid", null, "newest")).toEqual([]);
  });

  it("sorts Landsat oldest so July 19 comes before August 20, and clearest by area cloud", () => {
    const august = {
      ...scene("aug", { resolutionMeters: 30, cloudCover: 4, acquiredAt: "2024-08-20T18:45:00.000Z" }),
      sourceId: "landsat",
      itemId: "LC08_L2SP_044034_20240820_02_T1",
    };
    const july = {
      ...scene("jul", { resolutionMeters: 30, cloudCover: 80, acquiredAt: "2024-07-19T18:45:38.792Z" }),
      sourceId: "landsat",
      itemId: "LC08_L2SP_045034_20240719_02_T1",
    };
    const unlabeled = {
      ...scene("old-id", { resolutionMeters: 30, cloudCover: 10, acquiredAt: "not-a-date" }),
      sourceId: "landsat",
      itemId: "LC09_L2SP_044034_20240719_02_T1",
      acquiredAt: null,
    };
    expect(visibleScenes([august, july], "all", "landsat", "oldest").map((item) => item.itemId)).toEqual([
      "LC08_L2SP_045034_20240719_02_T1",
      "LC08_L2SP_044034_20240820_02_T1",
    ]);
    expect(orderedResults([august, unlabeled], "oldest").map((item) => item.itemId)[0]).toBe("LC09_L2SP_044034_20240719_02_T1");
    const newerCloudy = { ...scene("newer", { resolutionMeters: 10, cloudCover: 1, acquiredAt: "2024-08-20T00:00:00Z" }), areaCloudCover: 50 };
    const olderClear = { ...scene("older", { resolutionMeters: 10, cloudCover: 90, acquiredAt: "2024-07-19T00:00:00Z" }), areaCloudCover: 4 };
    expect(orderedResults([newerCloudy, olderClear], "clearest").map((item) => item.id)).toEqual(["older", "newer"]);
    expect(visibleScenes([newerCloudy, olderClear], "all", null, "clearest").map((item) => item.id)).toEqual(["older", "newer"]);
    expect(orderedResults([newerCloudy, olderClear], "newest").map((item) => item.id)).toEqual(["newer", "older"]);
  });

  it("drops a scene acquired outside From/To from the list and from the catalog total", () => {
    const dates = { from: "2026-02-01", to: "2026-08-31" };
    const inside = scene("aug", { resolutionMeters: 10, cloudCover: 0, acquiredAt: "2026-08-31T17:22:00Z" });
    const outside = {
      ...scene("dec", { resolutionMeters: 10, cloudCover: 0, acquiredAt: "2026-12-01T17:22:00Z" }),
      sourceName: "Sentinel-2 Collection 1 Level-2A",
    };
    const fromId = { ...outside, id: "from-id", acquiredAt: null, itemId: "S2C_MSIL2A_20261201T170221_N0511" };
    const elevation = { ...inside, id: "dem", sourceId: "copernicus-dem", acquiredAt: "2021-04-22T00:00:00Z" };
    expect(sceneInDateRange(inside, dates.from, dates.to)).toBe(true);
    expect(sceneInDateRange(outside, dates.from, dates.to)).toBe(false);
    expect(sceneInDateRange(fromId, dates.from, dates.to)).toBe(false);
    expect(sceneInDateRange(elevation, dates.from, dates.to)).toBe(true);
    expect(visibleScenes([inside, outside, fromId, elevation], "all", null, "oldest", 100, undefined, undefined, dates).map((item) => item.id)).toEqual([
      "dem",
      "aug",
    ]);
    expect(inRangeTotal(53, 0)).toBe(53);
    expect(inRangeTotal(53, 1)).toBe(52);
  });

  it("keeps a coordinate only when the footprint contains it, and a polygon only when it truly intersects", () => {
    const footprint = bboxPolygon([0, 0, 2, 2]);
    expect(geometryContainsPoint(footprint, 1, 1)).toBe(true);
    expect(geometryContainsPoint(footprint, 3, 1)).toBe(false);
    const beside = bboxPolygon([1.5, 1.5, 2.5, 2.5]);
    const triangle = {
      type: "Polygon" as const,
      coordinates: [[[0.6, 1.6], [1.6, 1.6], [1.6, 0.6], [0.6, 1.6]] as [number, number][]],
    };
    expect(geometriesIntersect(footprint, beside)).toBe(true);
    expect(geometriesIntersect(bboxPolygon([0, 0, 1, 1]), triangle)).toBe(false);
    const buffer = pointSearchGeometry(-97.75, 27.67);
    expect(areaKm2(buffer)).toBeGreaterThan(0.01);
    expect(areaKm2(buffer)).toBeLessThan(1);
    expect(geometryContainsPoint(buffer, -97.75, 27.67)).toBe(true);
  });

  it("filters Sentinel-2 and Landsat at 0, 10, 40, and 100 percent cloud", () => {
    const scenes = [
      optical("clear", "sentinel-2", 0),
      optical("s2-8", "sentinel-2", 8),
      optical("s2-10", "sentinel-2", 10),
      optical("s2-15", "sentinel-2", 15),
      optical("ls-40", "landsat", 40),
      optical("ls-40-1", "landsat", 40.1),
      optical("ls-73", "landsat", 73),
      optical("ls-unknown", "landsat", null),
      optical("hls-9", "hls", 9),
      optical("hls-40", "hls", 40),
      optical("naip", "naip", null),
      optical("s1", "sentinel-1", null),
    ];
    const ids = (max: number) => visibleScenes(scenes, "all", null, "newest", max).map((item) => item.id).sort();
    expect(ids(0)).toEqual(["clear", "ls-unknown", "naip", "s1"]);
    expect(ids(10)).toEqual(["clear", "hls-9", "ls-unknown", "naip", "s1", "s2-10", "s2-8"]);
    expect(ids(40)).toEqual(["clear", "hls-40", "hls-9", "ls-40", "ls-40-1", "ls-unknown", "naip", "s1", "s2-10", "s2-15", "s2-8"]);
    expect(ids(100)).toEqual(scenes.map((item) => item.id).sort());
  });

  it("keeps only the selected footprint when footprints are hidden", () => {
    const footprints = [
      { id: "a", selected: false },
      { id: "b", selected: true },
    ];
    expect(mapFootprints(footprints, false)).toEqual([{ id: "b", selected: true }]);
    expect(mapFootprints(footprints, true)).toEqual(footprints);
    expect(mapFootprints([{ id: "a", selected: false }], false)).toEqual([]);
  });
});

describe("full-resolution tiles", () => {
  it("picks a zoom near the scene resolution and builds a COG tile URL", () => {
    expect(nativeTileZoom(10, 37)).toBeGreaterThanOrEqual(14);
    expect(nativeTileZoom(10, 37)).toBeLessThanOrEqual(16);
    expect(nativeTileZoom(0.6, 30)).toBeGreaterThanOrEqual(18);
    expect(nativeTileZoom(30, 40)).toBeLessThanOrEqual(14);
    const url = sentinelCogTileUrl("https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/example/TCI.tif", 14, 2625, 6351);
    expect(url).toContain("titiler.xyz/cog/tiles/WebMercatorQuad/14/2625/6351.png");
    expect(url).toContain(encodeURIComponent("https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/example/TCI.tif"));
  });
});

describe("rate limit address", () => {
  it("uses only the platform address and ignores headers a visitor can forge", () => {
    const forged = {
      "x-forwarded-for": "203.0.113.9, 198.51.100.8",
      "x-real-ip": "203.0.113.4",
      "cf-connecting-ip": "198.51.100.7",
      forwarded: 'for=203.0.113.9',
      "x-nadir-visitor": "a".repeat(32),
      cookie: `nadir_rl=${"b".repeat(32)}`,
      "user-agent": "spoofed",
    };
    expect(platformClientAddress(new Headers({ ...forged, "x-vercel-forwarded-for": "192.0.2.10" }))).toBe("192.0.2.10");
    expect(platformClientAddress(new Headers({ ...forged, "x-vercel-forwarded-for": "203.0.113.9, 192.0.2.20" }))).toBe("192.0.2.20");
    expect(platformClientAddress(new Headers(forged))).toBe("direct");
    expect(platformClientAddress(new Headers({ "x-vercel-forwarded-for": "not-an-ip" }))).toBe("direct");
    expect(platformClientAddress(new Headers())).toBe("direct");
    expect(platformClientAddress(new Headers())).not.toBe("shared");
  });
});

describe("device location", () => {
  it("keeps a timeout message and stays quiet when location is denied or unavailable", () => {
    expect(locationFailureMessage("timeout")).toContain("timed out");
    expect(locationFailureMessage("unsupported")).toContain("does not share location");
  });

  it("asks for a position in the click turn, then reports denial, timeout, or success once", async () => {
    const denied = locationDouble((_success, error) => error(positionError(1)));
    const deniedErrors: string[] = [];
    requestDeviceLocation(() => undefined, (message) => deniedErrors.push(message), denied.sources);
    expect(denied.calls).toBe(1);
    expect(denied.options).toEqual({ enableHighAccuracy: false, timeout: LOCATION_TIMEOUT_MS, maximumAge: LOCATION_MAX_AGE_MS });
    expect(deniedErrors).toHaveLength(0);
    denied.resolveStatus({ state: "denied" });
    await Promise.resolve();
    expect(deniedErrors).toHaveLength(0);

    const timedOut = locationDouble((_success, error) => error(positionError(3)));
    const timeoutErrors: string[] = [];
    requestDeviceLocation(() => undefined, (message) => timeoutErrors.push(message), timedOut.sources);
    expect(timedOut.calls).toBe(2);
    expect(timedOut.attempts[1]).toEqual({ enableHighAccuracy: false, timeout: LOCATION_TIMEOUT_MS, maximumAge: Number.POSITIVE_INFINITY });
    expect(timeoutErrors).toEqual([locationFailureMessage("timeout")]);

    const missing = locationDouble((_success, error) => error(positionError(2)));
    const missingErrors: string[] = [];
    requestDeviceLocation(() => undefined, (message) => missingErrors.push(message), missing.sources);
    expect(missing.calls).toBe(2);
    expect(missingErrors).toHaveLength(0);

    const found = locationDouble((success) => {
      success({ coords: { longitude: -97.4, latitude: 27.8 } } as GeolocationPosition);
    });
    const points: { lng: number; lat: number }[] = [];
    requestDeviceLocation((point) => points.push(point), () => undefined, found.sources);
    expect(found.calls).toBe(1);
    expect(points).toEqual([{ lng: -97.4, lat: 27.8 }]);
  });

  it("uses a cached position when the first fix times out or is unavailable", () => {
    let tries = 0;
    const recovered = locationDouble((success, error) => {
      tries += 1;
      if (tries === 1) error(positionError(3));
      else success({ coords: { longitude: -97.4, latitude: 27.8 } } as GeolocationPosition);
    });
    const points: { lng: number; lat: number }[] = [];
    const errors: string[] = [];
    requestDeviceLocation((point) => points.push(point), (message) => errors.push(message), recovered.sources);
    expect(recovered.calls).toBe(2);
    expect(recovered.attempts[0]?.maximumAge).toBe(LOCATION_MAX_AGE_MS);
    expect(recovered.attempts[1]?.maximumAge).toBe(Number.POSITIVE_INFINITY);
    expect(points).toEqual([{ lng: -97.4, lat: 27.8 }]);
    expect(errors).toHaveLength(0);

    const second = locationDouble((success, error) => {
      if (second.calls === 1) error(positionError(2));
      else success({ coords: { longitude: -80, latitude: 25 } } as GeolocationPosition);
    });
    const cached: { lng: number; lat: number }[] = [];
    requestDeviceLocation((point) => cached.push(point), () => undefined, second.sources);
    expect(second.attempts[1]?.enableHighAccuracy).toBe(false);
    expect(cached).toEqual([{ lng: -80, lat: 25 }]);
  });
});

describe("open aerial, maxar, and geocoding", () => {
  it("keeps OpenAerialMap ground sample distance in meters", () => {
    const fine = oamToResult({
      _id: "abc",
      title: "Dogpatch",
      provider: "Local lab",
      uuid: "https://example.com/image.tif",
      acquisition_start: "2024-05-20",
      gsd: 0.018,
      bbox: [-122.4, 37.75, -122.38, 37.77],
      properties: {
        tms: "https://tiles.openaerialmap.org/abcdef12/0/0123456789abcdef0123456789abcdef/{z}/{x}/{y}.png",
        license: "CC-BY-4.0",
      },
    });
    expect(fine?.resolutionMeters).toBe(0.018);
    expect(fine?.resolutionLabel).toBe("0.02 m");
    expect(fine?.preview.type).toBe("tiles");
    if (fine?.preview.type === "tiles") expect(fine.preview.pathTemplate).toContain("ext=png");
    const current = oamToResult({
      _id: "plaza",
      title: "Plaza Entel",
      gsd: 0.08,
      bbox: [-63.16237, -17.726355, -63.159291, -17.724242],
      properties: {
        tms: "https://tiles.openaerialmap.org/69b6bf8cd23b32c8c4cb74b5/0/69b6bf8cd23b32c8c4cb74b6/{z}/{x}/{y}",
      },
    });
    expect(current?.preview.type).toBe("tiles");
    if (current?.preview.type === "tiles") {
      expect(current.preview.pathTemplate).toContain("root=69b6bf8cd23b32c8c4cb74b5%2F0%2F69b6bf8cd23b32c8c4cb74b6");
      expect(current.preview.pathTemplate).not.toContain("ext=");
      expect(current.preview.maxZoom).toBeGreaterThanOrEqual(21);
    }
    const odd = oamToResult({ title: "Odd", gsd: 50, bbox: [-122.4, 37.75, -122.38, 37.77] });
    expect(odd?.resolutionMeters).toBeNull();
    expect(odd?.resolutionLabel).toBe("Not provided");
    expect(oamToResult({ title: "No box", gsd: 1 })).toBeNull();
    const plaza = oamToResult({
      _id: "676e2c29a57d08000148d1c6",
      title: "Plaza Norte",
      uuid: "https://oin-hotosm-temp.s3.us-east-1.amazonaws.com/676e2a0ba57d08000148d1c4/0/676e2a0ba57d08000148d1c5.tif",
      bbox: [-74.043735, 4.761916, -74.041798, 4.763581],
      properties: { url: "s3://oin-hotosm/676e2a0ba57d08000148d1c4/0/676e2a0ba57d08000148d1c5.tif" },
    });
    expect(plaza?.warnings).toEqual([]);
    expect(plaza?.assets.find((asset) => asset.role === "full")?.downloadPath).toContain(
      "/api/download?source=aerial&item=676e2c29a57d08000148d1c6&asset=original",
    );
    expect(oamToResult({ title: "Bare", bbox: [-1, 0, 1, 1] })?.warnings).toEqual([]);
    expect(oamOriginalHref({ properties: { url: "s3://oin-hotosm/a/b.tif" } })).toBe(
      "https://oin-hotosm-prod.s3.us-east-1.amazonaws.com/a/b.tif",
    );
    expect(oamRecordFromPayload({ results: { uuid: "https://oin-hotosm-temp.s3.us-east-1.amazonaws.com/a.tif" } })?.uuid).toContain(
      "oin-hotosm-temp",
    );
  });

  it("matches Maxar open-data events by extent and date, not as measured scenes", () => {
    const event: MaxarEvent = {
      id: "Morocco-Flooding-Dec-2025",
      title: "Morocco flooding",
      bbox: [-9.2, 30.2, -5.5, 34.8],
      start: "2025-12-10",
      end: "2025-12-20",
      license: "CC-BY-NC-4.0",
      collectionUrl: "https://maxar-opendata.s3.amazonaws.com/events/Morocco-Flooding-Dec-2025/collection.json",
    };
    expect(eventsOverlapping([event], boxAround(-7.6, 33.5, 20), "2025-01-01", "2025-12-31")).toHaveLength(1);
    expect(eventsOverlapping([event], boxAround(-122.4, 37.7, 8), "2025-01-01", "2025-12-31")).toHaveLength(0);
    expect(eventsOverlapping([event], boxAround(-7.6, 33.5, 20), "2024-01-01", "2024-06-01")).toHaveLength(0);
    const missesTheSquare = {
      type: "Polygon" as const,
      coordinates: [[[-9.2, 36], [-5.5, 36], [-5.5, 34.9], [-9.2, 36]] as [number, number][]],
    };
    expect(eventsOverlapping([event], missesTheSquare, "2025-01-01", "2025-12-31")).toHaveLength(0);
    const result = eventToResult(event);
    expect(result.resolutionMeters).toBeNull();
    expect(result.resolutionLabel).toBe("About 0.30–0.50 m");
    expect(result.preview.type).toBe("tiles");
    expect(result.extras.find((row) => row.label === "Event start")?.value).toBe("Dec 10, 2025, 12:00 AM UTC");
    expect(result.needsOwnAccount).toBe(false);
    expect(result.priceKind).toBe("free");
  });

  it("converts Photon's extent order into a west-south-east-north box", () => {
    const place = photonToPlace({
      geometry: { coordinates: [-122.42, 37.77] },
      properties: { name: "San Francisco", extent: [-122.5, 37.83, -122.35, 37.7], country: "United States" },
    });
    expect(place?.bbox).toEqual([-122.5, 37.7, -122.35, 37.83]);
    expect(place?.label).toBe("San Francisco");
  });
});

describe("source order", () => {
  it("lists every catalog alphabetically by its display name", () => {
    expect(CATALOGS.filter((catalog) => catalog.searchable).map((catalog) => catalog.label)).toEqual([
      "Copernicus DEM",
      "HLS",
      "Landsat",
      "Maxar Open Data",
      "NAIP",
      "OpenAerialMap",
      "Sentinel-1",
      "Sentinel-2",
    ]);
    expect(CATALOGS.filter((catalog) => catalog.role === "account").map((catalog) => catalog.label)).toEqual([
      "Copernicus Data Space",
      "USGS EarthExplorer",
    ]);
    expect(CATALOGS.filter((catalog) => catalog.role === "quote").map((catalog) => catalog.label)).toEqual([
      "Airbus",
      "Maxar",
      "PlanetScope",
      "SkySat",
    ]);
  });
});

describe("provider URLs", () => {
  it("only publishes known public imagery hosts", () => {
    expect(resolvePublicHref("s3://sentinel-s1-l1c/path/scene.tif")).toBe(
      "https://sentinel-s1-l1c.s3.amazonaws.com/path/scene.tif",
    );
    expect(resolvePublicHref("s3://usgs-landsat/path/scene.tif")).toBeNull();
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("https://user:pass@example.com/a")).toBe(false);
    expect(parseTileIndex("22", "1", "1")).toEqual({ z: 22, x: 1, y: 1 });
    expect(parseTileIndex("23", "0", "0")).toBeNull();
    expect(parseTileIndex("2", "5", "0")).toBeNull();
  });

  it("streams a download only from an allowlisted host and names the file", async () => {
    expect(isAllowedDownloadUrl("https://sentinel-cogs.s3.us-west-2.amazonaws.com/scene.tif")).toBe(true);
    expect(isAllowedDownloadUrl("https://oin-hotosm-temp.s3.us-east-1.amazonaws.com/scene.tif")).toBe(true);
    expect(isAllowedDownloadUrl("https://oin-hotosm-prod.s3.us-east-1.amazonaws.com/scene.tif")).toBe(true);
    expect(isAllowedDownloadUrl("https://hls2euwest.blob.core.windows.net/hls2/scene.tif")).toBe(true);
    expect(isAllowedDownloadUrl("https://elevationeuwest.blob.core.windows.net/copernicus-dem/scene.tif")).toBe(true);
    expect(isAllowedDownloadUrl("https://example.com/scene.tif")).toBe(false);
    expect(isAllowedDownloadUrl("http://sentinel-cogs.s3.us-west-2.amazonaws.com/scene.tif")).toBe(false);
    expect(isAllowedDownloadUrl("https://user:pass@sentinel-cogs.s3.us-west-2.amazonaws.com/scene.tif")).toBe(false);
    expect(contentDisposition(attachmentFilename("tx_m_2709721_se_14_060_20241010", "https://naipeuwest.blob.core.windows.net/naip/example.tif", null))).toBe(
      'attachment; filename="tx_m_2709721_se_14_060_20241010.tif"',
    );
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.example/steal.tif" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(openAllowedDownload("https://sentinel-cogs.s3.us-west-2.amazonaws.com/a.tif", null)).rejects.toThrow(/redirect/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe("boundary files", () => {
  it("reads GeoJSON and KML polygons", () => {
    const geo = fromGeoJSONText(
      JSON.stringify({
        type: "Feature",
        properties: { name: "Mission" },
        geometry: sf,
      }),
      "bad",
    );
    expect(geo.name).toBe("Mission");
    expect(geo.geometry.type).toBe("Polygon");

    const kml = fromKmlText(`<?xml version="1.0" encoding="UTF-8"?>
      <kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Park</name>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>
      -122.42,37.77,0 -122.40,37.77,0 -122.40,37.79,0 -122.42,37.79,0 -122.42,37.77,0
      </coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`);
    expect(kml.name).toBe("Park");
    expect(kml.geometry.type).toBe("Polygon");
    expect(() => fromGeoJSONText(JSON.stringify({ type: "Point", coordinates: [0, 0] }), "bad")).toThrow(/No polygon/);
  });

  it("explains a zip that is not a shapefile", async () => {
    const zip = new JSZip();
    zip.file("notes.txt", "hello");
    const bytes = await zip.generateAsync({ type: "arraybuffer" });
    const file = new File([bytes], "boundary.zip");
    await expect(parseAreaFile(file)).rejects.toThrow(/shapefile|zip/i);

    const partial = new JSZip();
    partial.file("area.shp", "not a shapefile");
    const partialBytes = await partial.generateAsync({ type: "arraybuffer" });
    await expect(parseAreaFile(new File([partialBytes], "area.zip"))).rejects.toThrow(/missing/i);
  });
});

function plotGrid(count: number, lng: number, lat: number): [number, number][][][] {
  const dLng = 0.000035;
  const dLat = 0.000031;
  const stepLng = 0.0002;
  const stepLat = 0.00018;
  const columns = 6;
  return Array.from({ length: count }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const west = lng + column * stepLng;
    const south = lat + row * stepLat;
    const ring: [number, number][] = [
      [west, south],
      [west + dLng, south],
      [west + dLng, south + dLat],
      [west, south + dLat],
      [west, south],
    ];
    return [ring];
  });
}

function scene(
  id: string,
  patch: { resolutionMeters: number | null; cloudCover: number | null; acquiredAt: string },
) {
  return {
    id,
    sourceId: "sentinel-2",
    providerName: "ESA",
    sourceName: "Sentinel-2",
    itemId: id,
    title: id,
    acquiredAt: patch.acquiredAt,
    acquiredLabel: patch.acquiredAt,
    resolutionMeters: patch.resolutionMeters,
    resolutionLabel: formatResolutionMeters(patch.resolutionMeters),
    resolutionNote: null,
    cloudCover: patch.cloudCover,
    cloudLabel: "0%",
    priceKind: "free" as const,
    priceLabel: "Free",
    accessKind: "open" as const,
    accessLabel: "Open download",
    licenseName: null,
    licenseUrl: null,
    licenseNote: null,
    footprint: null,
    bbox: [-122.5, 37.5, -122.3, 37.8] satisfies BBox,
    cardImage: null,
    preview: { type: "none" as const, reason: "No preview" },
    previewNote: "No preview",
    fullResolutionNote: "Full file",
    assets: [],
    externalUrl: null,
    externalLabel: null,
    extras: [],
    warnings: [],
    shareAccessNote: "Public",
    needsOwnAccount: false,
    catalogLink: false,
    coverageNote: "Tile",
  };
}

function optical(id: string, sourceId: string, cloudCover: number | null) {
  return { ...scene(id, { resolutionMeters: 10, cloudCover, acquiredAt: "2026-01-01T00:00:00Z" }), sourceId };
}

function positionError(code: number): GeolocationPositionError {
  return { code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "" } as GeolocationPositionError;
}

function locationDouble(respond: (success: PositionCallback, error: PositionErrorCallback) => void) {
  let resolveStatus: (status: { state: "granted" | "denied" | "prompt" }) => void = () => undefined;
  const record = {
    calls: 0,
    options: undefined as PositionOptions | undefined,
    attempts: [] as PositionOptions[],
    resolveStatus: (status: { state: "granted" | "denied" | "prompt" }) => resolveStatus(status),
    sources: {} as {
      geolocation: Geolocation;
      permissions: { query: (descriptor: { name: "geolocation" }) => Promise<{ state: "granted" | "denied" | "prompt" }> };
    },
  };
  record.sources = {
    geolocation: {
      getCurrentPosition: (success, error, options) => {
        record.calls += 1;
        record.options = options;
        record.attempts.push({ ...(options ?? {}) });
        respond(success, error ?? (() => undefined));
      },
      watchPosition: () => 0,
      clearWatch: () => undefined,
    },
    permissions: {
      query: () => new Promise((resolve) => {
        resolveStatus = resolve;
      }),
    },
  };
  return record;
}
