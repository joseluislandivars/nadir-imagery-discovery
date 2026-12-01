import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { geojson, geometryFile, kml, measurementFeature, shapefileParts } from "@/lib/geometry-export";
import { measureAfterContextMenu, measureFeatures } from "@/lib/measure";

const line = measurementFeature("distance", [[0, 0], [1, 0]]);
const area = measurementFeature("area", [[0, 0], [1, 0], [1, 1]]);
const point = measurementFeature("point", [[-97.1, 30.2]]);
const points = measurementFeature("point", [[-97.1, 30.2], [-97, 30.3]]);

describe("measurement export", () => {
  it("keeps a right-click from adding a vertex in every mode", () => {
    for (const placed of [
      [[0, 0], [1, 0]] as [number, number][],
      [[0, 0], [1, 0], [1, 1]] as [number, number][],
      [[-97.1, 30.2]] as [number, number][],
    ]) {
      const settled = measureAfterContextMenu(placed);
      expect(settled.points).toEqual(placed);
      expect(settled.finished).toBe(true);
      expect(settled.open).toBe(false);
    }
    const closed = measureFeatures("area", [[0, 0], [1, 0], [1, 1]], null, true).features.find((feature) => feature.geometry.type === "Polygon");
    expect(closed?.geometry.type === "Polygon" ? closed.geometry.coordinates[0] : []).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]]);
  });

  it.each([
    ["line", line, "LineString", 3],
    ["area", area, "Polygon", 5],
    ["point", point, "Point", 1],
    ["points", points, "MultiPoint", 8],
  ] as const)("writes %s as GeoJSON, KML, and a matching shapefile", async (_name, feature, geoType, shapeType) => {
    expect(feature).not.toBeNull();
    const parsed = JSON.parse(geojson(feature!)) as { geometry: { type: string; coordinates: unknown }; properties: Record<string, number> };
    expect(parsed.geometry.type).toBe(geoType);
    const markup = kml(feature!);
    if (geoType === "Point") {
      expect(markup).toContain("<Point>");
      expect(parsed.properties.lat).toBeCloseTo(30.2);
      expect(parsed.properties.lon).toBeCloseTo(-97.1);
    } else if (geoType === "MultiPoint") {
      expect(markup).toContain("<MultiGeometry>");
      expect(parsed.geometry.coordinates).toEqual([[-97.1, 30.2], [-97, 30.3]]);
    } else if (geoType === "LineString") {
      expect(markup).toContain("<LineString>");
      expect(parsed.properties.length_m).toBeGreaterThan(100_000);
      expect(parsed.properties.length_ft).toBeCloseTo(parsed.properties.length_m / 0.3048, 0);
    } else {
      expect(markup).toContain("<Polygon>");
      expect(parsed.properties.area_m2).toBeGreaterThan(0);
      expect(parsed.properties.perimeter_m).toBeGreaterThan(0);
      expect(parsed.properties.acres).toBeCloseTo(parsed.properties.area_m2 / 4046.8564224, 2);
      expect(parsed.geometry.coordinates).toEqual([[[0, 0], [1, 0], [1, 1], [0, 0]]]);
    }
    for (const format of ["geojson", "kml", "shp"] as const) {
      const file = await geometryFile(feature!, format);
      expect(file.filename.startsWith(feature!.name)).toBe(true);
    }
    const parts = shapefileParts(feature!);
    expect(new DataView(parts.shp.buffer).getInt32(32, true)).toBe(shapeType);
    expect(parts.prj).toContain("WGS_1984");
  });
});
