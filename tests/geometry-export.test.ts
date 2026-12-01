import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { geojson, geometryFile, kml, shapefileParts, type ExportFeature } from "@/lib/geometry-export";

const area: ExportFeature = {
  name: "area",
  geometry: {
    type: "Polygon",
    coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  },
  properties: { area_m2: 1234.5 },
};

const line: ExportFeature = {
  name: "line",
  geometry: { type: "LineString", coordinates: [[0, 0], [1, 0]] },
  properties: { length_m: 111319.49 },
};

describe("geometry export", () => {
  it("writes area and length into GeoJSON and KML", () => {
    const areaJson = JSON.parse(geojson(area)) as { properties: { area_m2: number }; geometry: { type: string } };
    expect(areaJson.geometry.type).toBe("Polygon");
    expect(areaJson.properties.area_m2).toBe(1234.5);
    expect(kml(area)).toContain("<Data name=\"area_m2\"><value>1234.5</value></Data>");
    expect(kml(line)).toContain("<LineString>");
    expect(kml(line)).toContain("length_m");
  });

  it("zips a WGS84 shapefile with the attribute", async () => {
    const parts = shapefileParts(line);
    expect(new DataView(parts.shp.buffer).getInt32(32, true)).toBe(3);
    expect(parts.prj).toContain("WGS_1984");
    expect(new TextDecoder().decode(parts.dbf)).toContain("111319.49");
    const file = await geometryFile(area, "shp");
    expect(file.filename).toBe("area.zip");
    const zip = await JSZip.loadAsync(await file.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["area.dbf", "area.prj", "area.shp", "area.shx"]);
    const shp = await zip.file("area.shp")!.async("uint8array");
    const shpView = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
    expect(shpView.getInt32(32, true)).toBe(5);
    expect(await zip.file("area.prj")!.async("string")).toContain("WGS_1984");
  });
});
