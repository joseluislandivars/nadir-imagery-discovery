import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { writeGeoTiff } from "@/lib/geotiff-write";

describe("geotiff writer", () => {
  it("round-trips signed samples, nodata, scale, and an overview", async () => {
    const samples = new Int16Array([190, 1930, -9999, 200, 210, 220, 230, 240]);
    const buffer = writeGeoTiff({
      samples,
      width: 2,
      height: 2,
      channels: 2,
      kind: "int16",
      originX: 100,
      originY: 200,
      pixelX: 10,
      pixelY: 10,
      epsg: 32614,
      nodata: -9999,
      bands: [
        { description: "Red", color: "Red", scale: 0.0001, offset: 0 },
        { description: "NIR", color: "Undefined", scale: 0.0001, offset: 0 },
      ],
    });
    const tiff = await fromArrayBuffer(buffer);
    const image = await tiff.getImage();
    expect(image.getWidth()).toBe(2);
    expect(image.getSamplesPerPixel()).toBe(2);
    expect(await tiff.getImageCount()).toBeGreaterThan(1);
    expect(image.getGDALNoData()).toBe(-9999);
    const raster = await image.readRasters({ interleave: true });
    expect(Number(raster[0])).toBe(190);
    expect(Number(raster[2])).toBe(-9999);
  });
});
