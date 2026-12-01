import gdal from "gdal-async";
import { describe, expect, it } from "vitest";
import { hlsBandToken, hlsFilename, hlsHref, hlsStackBands, matchAsset } from "@/lib/hls";
import { stackLocalBands } from "@/lib/hls-gdal";
import { VISUAL_NOTE, matchBandMeans, visualRgb } from "@/lib/visual";
import { upscaleDescription, upscaleModelFor } from "@/lib/upscale";

describe("HLS bands", () => {
  it("keeps the core bands and adds only the optional ones for that sensor", () => {
    expect(hlsStackBands("L30", { coastal: false, cirrus: false, rededge: true, vapor: true, fmask: true, thermal: true })).toEqual([
      "B02",
      "B03",
      "B04",
      "B05",
      "B06",
      "B07",
    ]);
    expect(hlsStackBands("L30", { coastal: true, cirrus: true, rededge: false, vapor: false, fmask: false, thermal: false })).toEqual([
      "B01",
      "B02",
      "B03",
      "B04",
      "B05",
      "B06",
      "B07",
      "B09",
    ]);
    expect(hlsStackBands("S30", { coastal: true, cirrus: true, rededge: true, vapor: true, fmask: true, thermal: true })).toEqual([
      "B01",
      "B02",
      "B03",
      "B04",
      "B05",
      "B06",
      "B07",
      "B08",
      "B8A",
      "B09",
      "B10",
      "B11",
      "B12",
    ]);
    expect(hlsBandToken(["B02", "B03", "B04", "B05", "B06", "B07"])).toBe("B02-B07");
    expect(hlsFilename("HLS.L30.T14RQS.2026001T170000.v2.0", ["B02", "B03", "B04", "B05", "B06", "B07"], true)).toContain("_B02-B07_area.tif");
  });

  it("matches asset keys without caring about case", () => {
    const assets = { Fmask: { href: "https://example.test/fmask.tif" }, B04: { href: "https://example.test/red.tif" } };
    expect(matchAsset(assets, "fmask")?.href).toContain("fmask");
    expect(matchAsset(assets, "b04")?.href).toContain("red");
    const href = hlsHref("/api/download?source=hls&item=HLS.L30.x&asset=B04&clip=1&bbox=1,2,3,4", {
      coastal: true,
      cirrus: false,
      rededge: false,
      vapor: false,
      fmask: true,
      thermal: true,
    });
    expect(href).toContain("coastal=1");
    expect(href).not.toContain("fmask=1");
    expect(hlsHref(href, { coastal: false, cirrus: false, rededge: false, vapor: false, fmask: false, thermal: false }, "thermal")).toContain("part=thermal");
  });
});

describe("HLS stack", () => {
  it("writes int16 samples with scale, nodata, names, and the source CRS", () => {
    const token = "hls-test";
    writeBand(`/vsimem/${token}-a.tif`, [190, 200, -9999, 1930]);
    writeBand(`/vsimem/${token}-b.tif`, [10, 20, 30, 40]);
    const bytes = stackLocalBands(
      [
        { path: `/vsimem/${token}-a.tif`, description: "B04", scale: 0.0001, offset: 0, nodata: -9999, kind: "int16", color: "Red" },
        { path: `/vsimem/${token}-b.tif`, description: "B03", scale: 0.0001, offset: 0, nodata: -9999, kind: "int16", color: "Green" },
      ],
      null,
      64,
    );
    const dataset = gdal.open(bytes);
    expect(dataset.rasterSize.x).toBe(2);
    expect(dataset.bands.count()).toBe(2);
    const red = dataset.bands.get(1);
    expect(red.description).toBe("B04");
    expect(red.scale).toBeCloseTo(0.0001);
    expect(red.offset).toBe(0);
    expect(red.noDataValue).toBe(-9999);
    expect(red.pixels.get(0, 0)).toBe(190);
    expect(red.pixels.get(0, 1)).toBe(-9999);
    expect(dataset.bands.get(2).description).toBe("B03");
    expect(dataset.srs?.getAuthorityCode()).toBe("32614");
    dataset.close();
    gdal.vsimem.release(`/vsimem/${token}-a.tif`);
    gdal.vsimem.release(`/vsimem/${token}-b.tif`);
  });

  it("clips the window with GDAL and keeps the sample that was inside it", () => {
    const token = "hls-clip";
    const file = `/vsimem/${token}.tif`;
    const dataset = gdal.open(file, "w", "GTiff", 4, 4, 1, gdal.GDT_Int16);
    dataset.geoTransform = [-97.4, 0.001, 0, 27.7, 0, -0.001];
    dataset.srs = gdal.SpatialReference.fromEPSG(4326);
    const values = new Int16Array(16);
    values[0] = 190;
    values[5] = 1930;
    dataset.bands.get(1).pixels.write(0, 0, 4, 4, values);
    dataset.bands.get(1).noDataValue = -9999;
    dataset.flush();
    dataset.close();
    const bytes = stackLocalBands(
      [{ path: file, description: "B04", scale: 0.0001, offset: 0, nodata: -9999, kind: "int16", color: "Red" }],
      [-97.399, 27.696, -97.397, 27.699],
      64,
    );
    const clipped = gdal.open(bytes);
    expect(clipped.rasterSize.x).toBeGreaterThan(0);
    expect(clipped.bands.get(1).description).toBe("B04");
    expect(clipped.bands.get(1).pixels.get(0, 0)).toBe(1930);
    clipped.close();
    gdal.vsimem.release(file);
  });
});

describe("Satlas visual", () => {
  it("matches the source brightness and records that the file is not reflectance", () => {
    const source = new Float32Array([0.13, 0.13, 0.12, 0.12, 0.08, 0.08]);
    const hot = new Float32Array([0.35, 0.35, 0.34, 0.34, 0.25, 0.25]);
    const bytes = visualRgb(hot, 2, 1, source, 2, 1);
    const matched = new Float32Array(hot);
    matchBandMeans(matched, 2, source, 2, 3);
    expect(matched[0]).toBeCloseTo(0.13);
    expect(bytes[0]).toBeGreaterThan(40);
    expect(bytes[0]).toBeLessThan(120);
    expect(upscaleDescription(upscaleModelFor("hls")!, "hls")).toContain(VISUAL_NOTE);
    expect(upscaleDescription(upscaleModelFor("landsat")!, "landsat")).toContain(VISUAL_NOTE);
    expect(upscaleDescription(upscaleModelFor("sentinel-2")!, "sentinel-2")).not.toContain(VISUAL_NOTE);
  });
});

function writeBand(file: string, values: number[]) {
  const dataset = gdal.open(file, "w", "GTiff", 2, 2, 1, gdal.GDT_Int16);
  dataset.geoTransform = [500000, 30, 0, 4200000, 0, -30];
  dataset.srs = gdal.SpatialReference.fromEPSG(32614);
  const band = dataset.bands.get(1);
  band.pixels.write(0, 0, 2, 2, new Int16Array(values));
  band.noDataValue = -9999;
  dataset.flush();
  dataset.close();
}
