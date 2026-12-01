import { describe, expect, it } from "vitest";
import { nextAoiShown, northeastCorner } from "@/lib/aoi-view";
import { passesCloud } from "@/lib/analysis";
import { assessDateRange, uploadRejectionClearsOutline } from "@/lib/dates";
import { areaFavoriteTitle, sceneFavoriteTitle } from "@/lib/favorites";
import { cloudSearchCeiling, displayedCloudPercent, formatCloudCover } from "@/lib/format";
import { mappedEventStart, type MaxarEvent } from "@/lib/maxar";
import { formatUtm, geodesicLengthMeters } from "@/lib/measure";
import { writeShare } from "@/lib/share";
import { radarTileUrl } from "@/lib/tiles";
import { withinCloudLimit } from "@/lib/view-results";
import type { ImageryResult } from "@/lib/types";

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
