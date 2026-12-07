import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { buildNdviTiff } from "@/lib/ndvi-tiff";
import { ndviDownloadHref } from "@/lib/downloads";
import { NDVI_ENABLED, ndviColor, ndviSpec, ndviValue, reflectance } from "@/lib/ndvi";

describe("NDVI", () => {
  it("stays off, with no download and no tile request, until the flag is on", () => {
    expect(NDVI_ENABLED).toBe(false);
    expect(ndviDownloadHref("sentinel-2", "S2C_MSIL2A_20260831T170000", null)).toBeNull();
  });

  it("applies Sentinel-2 offset, HLS band choice, and Landsat scale", () => {
    const sentinel = ndviSpec("sentinel-2", "S2");
    expect(sentinel).toMatchObject({ red: "red", nir: "nir", scale: 0.0001, offset: -0.1, nodata: 0 });
    expect(reflectance(0, sentinel!)).toBeNull();
    expect(reflectance(2000, sentinel!)).toBeCloseTo(0.1);
    expect(ndviSpec("hls", "HLS.L30.T14RPU.2024001")?.nir).toBe("B05");
    expect(ndviSpec("hls", "HLS.S30.T14RPU.2024001")?.nir).toBe("B08");
    const landsat = ndviSpec("landsat", "LC09");
    expect(reflectance(10_000, landsat!)).toBeCloseTo(10_000 * 0.0000275 - 0.2);
    expect(ndviValue(0.1, 0.3)).toBeCloseTo(0.5);
    expect(ndviValue(null, 0.2)).toBeNull();
    expect(ndviColor(null)[3]).toBe(0);
    expect(ndviColor(1)[3]).toBe(255);
    expect(ndviColor(-1)[0]).toBeGreaterThan(ndviColor(1)[0]);
  });

  it("writes a one-band float32 GeoTIFF with NaN nodata and predictor 3", async () => {
    const bytes = buildNdviTiff(Float32Array.from([0.2, Number.NaN, -0.4, 0.8]), {
      width: 2,
      height: 2,
      originX: 500000,
      originY: 3400000,
      pixelX: 10,
      pixelY: 10,
      epsg: 32614,
    });
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    const image = await fromArrayBuffer(copy);
    const tiff = await image.getImage();
    expect(tiff.getSamplesPerPixel()).toBe(1);
    expect(tiff.getSampleFormat()).toBe(3);
    expect(await tiff.fileDirectory.loadValue("Compression")).toBe(8);
    expect(await tiff.fileDirectory.loadValue("Predictor")).toBe(3);
    expect(Number.isNaN(tiff.getGDALNoData())).toBe(true);
    const raster = await tiff.readRasters({ samples: [0] });
    const values = Array.isArray(raster) ? raster[0] : raster;
    expect(values?.[0]).toBeCloseTo(0.2);
    expect(Number.isNaN(values?.[1] ?? 0)).toBe(true);
  });
});
