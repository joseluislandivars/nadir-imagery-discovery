import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { writeGeoTiff } from "@/lib/geotiff-write";
import { hlsBandToken, hlsFilename, hlsHref, hlsStackBands, matchAsset } from "@/lib/hls";
import { toInt16 } from "@/lib/samples";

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

describe("signed samples", () => {
  it("turns an unsigned read of two's-complement bits back into int16", () => {
    const unsigned = new Uint16Array([190, 55537, 1930]);
    const signed = toInt16(unsigned, 1, 16);
    expect(signed[0]).toBe(190);
    expect(signed[1]).toBe(-9999);
    expect(signed[2]).toBe(1930);
    expect(toInt16(new Int16Array([190, -9999]), 2, 16)).toEqual(new Int16Array([190, -9999]));
  });

  it("writes int16 with scale, nodata, and the band name", async () => {
    const bytes = writeGeoTiff({
      samples: new Int16Array([190, -9999, 1930, 200]),
      width: 2,
      height: 2,
      channels: 1,
      kind: "int16",
      originX: 500000,
      originY: 4200000,
      pixelX: 30,
      pixelY: 30,
      epsg: 32614,
      nodata: -9999,
      bands: [{ description: "B04", color: "Red", scale: 0.0001, offset: 0 }],
    });
    const image = await (await fromArrayBuffer(bytes)).getImage();
    const raster = await image.readRasters({ interleave: false });
    const red = Array.isArray(raster) ? raster[0] : raster;
    expect(red?.[0]).toBe(190);
    expect(red?.[1]).toBe(-9999);
    expect(image.getGDALNoData()).toBe(-9999);
    const metadata = await image.getGDALMetadata(0);
    expect(metadata?.DESCRIPTION).toBe("B04");
    expect(Number(metadata?.SCALE)).toBeCloseTo(0.0001);
  });
});
