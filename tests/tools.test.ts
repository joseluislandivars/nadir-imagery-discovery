import { describe, expect, it } from "vitest";
import { CATALOGS, SOURCE_HINTS } from "@/lib/catalog";
import { nextAoiShown, northeastCorner } from "@/lib/aoi-view";
import { passesCloud } from "@/lib/analysis";
import { assessDateRange, uploadRejectionClearsOutline } from "@/lib/dates";
import { areaFavoriteTitle, sceneFavoriteTitle } from "@/lib/favorites";
import { cloudSearchCeiling, displayedCloudPercent, formatCloudCover } from "@/lib/format";
import { mappedEventStart, type MaxarEvent } from "@/lib/maxar";
import { formatUtm, geodesicLengthMeters, measureAfterContextMenu, measureFeatures } from "@/lib/measure";
import { writeShare } from "@/lib/share";
import { areaDownloadHref, parseClipBBox } from "@/lib/downloads";
import { styleKeepingCamera } from "@/lib/map-style";
import { dBPercentileRescale, radarTileUrl, sceneFitZoom, sceneSelectionFit } from "@/lib/tiles";
import { withinCloudLimit } from "@/lib/view-results";
import type { ImageryResult } from "@/lib/types";

describe("source hints", () => {
  it("keeps one short line for every searchable catalog", () => {
    for (const catalog of CATALOGS.filter((item) => item.searchable)) {
      const hint = SOURCE_HINTS[catalog.id];
      expect(hint, catalog.id).toBeTruthy();
      const words = hint.replace(/[.,~]/g, "").split(/\s+/).filter(Boolean);
      expect(words.length, hint).toBeLessThanOrEqual(10);
      expect(words.length, hint).toBeGreaterThan(2);
    }
    expect(SOURCE_HINTS["sentinel-1"]).toContain("10 m");
    expect(SOURCE_HINTS["sentinel-2"]).toContain("5-day");
    expect(SOURCE_HINTS.landsat).toContain("1982");
  });
});

describe("area outline visibility", () => {
  it("hides without forgetting the search, and shows again without moving the map", () => {
    expect(nextAoiShown("hide")).toBe(false);
    expect(nextAoiShown("show")).toBe(true);
    expect(nextAoiShown("search")).toBe(true);
    expect(nextAoiShown("clear")).toBe(true);
    expect(northeastCorner([-10, 1, 4, 8])).toEqual([4, 8]);
  });

  it("drops poly from a cleared share link", () => {
    const path = writeShare({
      lat: 30,
      lng: -97,
      zoom: 12,
      geometry: null,
      from: "2024-01-01",
      to: "2024-06-01",
    }).path;
    expect(path).not.toContain("poly=");
    expect(path).not.toContain("bbox=");
  });
});

describe("cloud slider precision", () => {
  it("keeps a scene whose label rounds to 0% when the slider is at 0", () => {
    expect(formatCloudCover(0.04, true)).toBe("0%");
    expect(displayedCloudPercent(0.04)).toBe(0);
    expect(passesCloud({ sourceId: "sentinel-2", cloudCover: 0.04 }, 0, null)).toBe(true);
    expect(passesCloud({ sourceId: "hls", cloudCover: 0.06 }, 0, null)).toBe(false);
    expect(cloudSearchCeiling(0)).toBeGreaterThanOrEqual(0.04);
    expect(cloudSearchCeiling(0)).toBeLessThan(0.05);
    expect(formatCloudCover(0.04, true)).toBe("0%");
    expect(displayedCloudPercent(cloudSearchCeiling(0))).toBe(0);
    expect(withinCloudLimit(scene("sentinel-1", null), 0)).toBe(true);
    expect(withinCloudLimit(scene("copernicus-dem", null), 0)).toBe(true);
  });
});

describe("saved names and dates", () => {
  it("names a saved area from the file or place, and a scene from its title", () => {
    expect(areaFavoriteTitle("fields.geojson", null)).toBe("fields.geojson");
    expect(areaFavoriteTitle("Saved area", null)).toBe("Search area");
    expect(areaFavoriteTitle("area", { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] })).toBe("0.5000, 0.5000");
    expect(sceneFavoriteTitle({ ...scene("sentinel-2", 1), title: "Sentinel-2 Collection 1 Level-2A", sourceName: "Sentinel-2 Collection 1 Level-2A", acquiredLabel: "Oct 10, 2024" })).toContain("Oct 10, 2024");
    expect(sceneFavoriteTitle({ ...scene("maxar-open", null), title: "Cyclone Ditwah", sourceName: "Maxar Open Data" })).toBe("Cyclone Ditwah");
  });

  it("does not search a half-edited or oversized date range", () => {
    expect(assessDateRange("2024-01", "2024-02-01").complete).toBe(false);
    expect(assessDateRange("2010-01-01", "2026-01-01")).toEqual({
      complete: true,
      error: "Choose a date range of 10 years or less.",
    });
    expect(assessDateRange("2024-01-01", "2024-06-01")).toEqual({ complete: true, error: null });
  });

  it("clears a previous outline only when the rejected file is a polygon that cannot be searched", () => {
    expect(uploadRejectionClearsOutline("This area is too large to search. Zoom in or draw a box up to about 200 by 200 km.")).toBe(true);
    expect(uploadRejectionClearsOutline("The file could not be read.")).toBe(false);
  });
});

describe("maxar and radar overlays", () => {
  it("does not treat a pre-event baseline as the event start", () => {
    const event: MaxarEvent = {
      id: "Cyclone-Ditwah-Sri-Lanka-Nov-2025",
      title: "Cyclone Ditwah Sri Lanka November 2025",
      bbox: [79.7, 5.9, 80.2, 7.5],
      start: "2025-01-17T05:06:44.000Z",
      end: "2025-12-05T08:00:38.000Z",
      license: "CC-BY-NC-4.0",
      collectionUrl: "https://maxar-opendata.s3.amazonaws.com/events/Cyclone-Ditwah-Sri-Lanka-Nov-2025/collection.json",
    };
    expect(mappedEventStart(event)).toBe("2025-11-01");
  });

  it("stretches Sentinel-1 VV into decibels", () => {
    const url = radarTileUrl("https://sentinel-s1-l1c.s3.amazonaws.com/vv.tif", 8, 1, 2);
    expect(url).toContain("expression=10*log10");
    expect(url).toContain("b1*b1");
    expect(url).toContain("rescale=26%2C52");
    expect(dBPercentileRescale({ b1: { percentile_2: 12.2, percentile_98: 31.8 } })).toBe("12.2,31.8");
    expect(dBPercentileRescale({})).toBe("26,52");
  });

  it("zooms a small scene past the search zoom and keeps a wide tile near its native zoom", () => {
    const tiny = sceneFitZoom([-97.0002, 30.0001, -96.9997, 30.0004], 0.1, 30);
    expect(tiny).toBeGreaterThan(14);
    const wide = sceneFitZoom([-98, 29, -96, 31], 10, 30);
    expect(wide).toBeLessThanOrEqual(16);
    const view: [number, number, number, number] = [-97.2, 30.4, -97, 30.6];
    expect(sceneSelectionFit([-97.15, 30.45, -97.05, 30.55], view, 10, 30)).toBeGreaterThan(10);
    expect(sceneSelectionFit([-98, 29, -96, 31], view, 10, 30)).toBeNull();
    expect(sceneSelectionFit([-95, 32, -94, 33], view, 10, 30)).not.toBeNull();
  });

  it("keeps the camera when the basemap style changes", () => {
    const style = styleKeepingCamera({
      version: 8,
      center: [10, 20],
      zoom: 3,
      bearing: 40,
      pitch: 50,
      roll: 5,
      layers: [],
    });
    expect(style).not.toHaveProperty("center");
    expect(style).not.toHaveProperty("zoom");
    expect(style).not.toHaveProperty("bearing");
    expect(style).not.toHaveProperty("pitch");
    expect(style.layers).toEqual([]);
  });
});

describe("area downloads", () => {
  it("clips a proxied scene and leaves a direct file as a single download", () => {
    const href = areaDownloadHref("/api/download?source=sentinel-2&item=S2A&asset=visual", [-97.1, 30.2, -97, 30.3]);
    expect(href).toContain("clip=1");
    expect(href).toContain("bbox=-97.10000%2C30.20000%2C-97.00000%2C30.30000");
    expect(areaDownloadHref("https://example.com/scene.tif", [-97, 30, -96, 31])).toBeNull();
    expect(parseClipBBox("-97.1,30.2,-97,30.3")).toEqual([-97.1, 30.2, -97, 30.3]);
    expect(parseClipBBox("0,1,0,2")).toBeNull();
  });
});

describe("measure", () => {
  it("measures a degree of longitude at the equator and a known UTM point", () => {
    const meters = geodesicLengthMeters([
      [0, 0],
      [1, 0],
    ]);
    expect(meters).toBeGreaterThan(111_000);
    expect(meters).toBeLessThan(111_400);
    const utm = formatUtm(37.7749, -122.4194);
    expect(utm.startsWith("10N 551131")).toBe(true);
  });

  it("finishes on a right-click without adding that point", () => {
    const placed: [number, number][] = [[0, 0], [1, 0]];
    const settled = measureAfterContextMenu(placed);
    expect(settled.open).toBe(false);
    expect(settled.finished).toBe(true);
    expect(settled.points).toEqual(placed);
    expect(settled.points).not.toBe(placed);
    const line = measureFeatures("distance", settled.points, [2, 0], settled.finished).features.find((feature) => feature.geometry.type === "LineString");
    expect(line?.geometry.type === "LineString" ? line.geometry.coordinates : []).toEqual(placed);
  });
});

function scene(sourceId: string, cloudCover: number | null): ImageryResult {
  return {
    id: sourceId,
    sourceId,
    providerName: sourceId,
    sourceName: sourceId,
    itemId: sourceId,
    title: sourceId,
    acquiredAt: null,
    acquiredLabel: "Not provided",
    resolutionMeters: null,
    resolutionLabel: "Not provided",
    resolutionNote: null,
    cloudCover,
    cloudLabel: "0%",
    priceKind: "free",
    priceLabel: "Free",
    accessKind: "open",
    accessLabel: "Open download",
    licenseName: null,
    licenseUrl: null,
    licenseNote: null,
    footprint: null,
    bbox: null,
    cardImage: null,
    preview: { type: "none", reason: "No preview" },
    previewNote: "",
    fullResolutionNote: "",
    assets: [],
    externalUrl: null,
    externalLabel: "Open",
    extras: [],
    warnings: [],
    shareAccessNote: "",
    needsOwnAccount: false,
    catalogLink: false,
    coverageNote: "",
  };
}
