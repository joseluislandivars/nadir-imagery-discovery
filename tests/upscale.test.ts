import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { readCached, writeCached, type Timed } from "@/lib/bounded-cache";
import { UPSCALE_BLOCKED_BYTES, UPSCALE_MODEL_FILES } from "@/lib/upscale-models";
import { removePhaseGrid } from "@/lib/sen2-phase-grid";
import { writeUpscaleGeotiff } from "@/lib/upscale-tiff";
import {
  UPSCALE_MAX_WAITING,
  UPSCALE_SCALE,
  upscaleQueueAccepts,
  blendUpscale,
  centerWindow,
  clampReflectanceFloor,
  clipPixelWindow,
  cropPlanar,
  extractTile,
  invertDisplayStretch,
  reflectIndex,
  reflectPadPlanar,
  reorderPlanar,
  SEN2_OUTPUT_INDEX,
  addBoaOffset,
  scaleSamples,
  scaledAffine,
  tileOrigins,
  upscaleCitation,
  upscaleDescription,
  upscaleModelFor,
  aoiExceedsUpscale,
  upscaleRequestOpen,
  windowAffine,
} from "@/lib/upscale";

describe("bounded caches and the upscale queue", () => {
  it("forgets expired entries and keeps only the newest keys", () => {
    const map = new Map<string, Timed<string>>();
    writeCached(map, "a", "one", 0, 2);
    writeCached(map, "b", "two", 1, 2);
    writeCached(map, "c", "three", 2, 2);
    expect([...map.keys()]).toEqual(["b", "c"]);
    expect(readCached(map, "b", 2, 10)).toBe("two");
    expect(readCached(map, "b", 20, 10)).toBeUndefined();
    expect(map.has("b")).toBe(false);
  });

  it("turns away an upscale when one job is running and two are waiting", () => {
    expect(upscaleQueueAccepts(0, 0)).toBe(true);
    expect(upscaleQueueAccepts(1, UPSCALE_MAX_WAITING - 1)).toBe(true);
    expect(upscaleQueueAccepts(1, UPSCALE_MAX_WAITING)).toBe(false);
  });
});

describe("upscale model files", () => {
  it("matches the pinned sha256 and is not a pickle graph", async () => {
    expect(UPSCALE_MODEL_FILES.map((file) => file.name)).toEqual([
      "sen2sr-lite-10band-x4.onnx",
      "sen2sr-lite-10band-x4.onnx.data",
      "satlas-esrgan-1s2.onnx",
    ]);
    for (const file of UPSCALE_MODEL_FILES) {
      const bytes = await readFile(path.join(process.cwd(), "models", file.name));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(file.sha256);
      if (!file.name.endsWith(".onnx")) continue;
      expect(bytes[0]).not.toBe(0x80);
      for (const token of UPSCALE_BLOCKED_BYTES) expect(bytes.includes(token)).toBe(false);
    }
  });
});

describe("upscale model choice", () => {
  it("picks the model from the source and skips radar and elevation", () => {
    expect(upscaleModelFor("sentinel-2")?.id).toBe("sen2sr");
    expect(upscaleModelFor("sentinel-2")?.bands).toEqual(["B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B11", "B12"]);
    expect(upscaleModelFor("hls")?.id).toBe("satlas");
    expect(upscaleModelFor("hls")?.normalize).toBe("unit");
    expect(upscaleModelFor("landsat")?.id).toBe("satlas");
    expect(upscaleModelFor("landsat")?.normalize).toBe("landsat");
    expect(upscaleModelFor("aerial")).toBeNull();
    expect(upscaleModelFor("maxar-open")).toBeNull();
    expect(upscaleModelFor("sentinel-1")).toBeNull();
    expect(upscaleModelFor("copernicus-dem")).toBeNull();
    expect(upscaleModelFor("naip")).toBeNull();
  });
});

describe("upscale tiles", () => {
  it("covers the right and bottom edges, including lengths that are not a multiple of the tile", () => {
    for (const length of [10, 64, 80, 100, 128, 160]) {
      const origins = tileOrigins(length, 64, 16);
      const covered = Array.from({ length }, () => false);
      for (const origin of origins) {
        expect(origin).toBeGreaterThanOrEqual(0);
        expect(origin + Math.min(64, length)).toBeLessThanOrEqual(Math.max(length, 64));
        for (let index = origin; index < Math.min(length, origin + 64); index += 1) covered[index] = true;
      }
      expect(covered.every(Boolean)).toBe(true);
      if (length > 64) expect(origins[origins.length - 1]! + 64).toBe(length);
    }
    expect(tileOrigins(64, 64, 16)).toEqual([0]);
  });

  it("reflects padding and blends the overlap without holes", () => {
    expect(reflectIndex(-1, 5)).toBe(1);
    expect(reflectIndex(5, 5)).toBe(3);
    const width = 6;
    const height = 6;
    const channels = 1;
    const source = new Float32Array(width * height).fill(0);
    const left = extractTile(source, width, height, channels, 0, 0, 4);
    const right = extractTile(source.fill(1), width, height, channels, 2, 2, 4);
    source.fill(0);
    const zeros = extractTile(source, width, height, channels, 0, 0, 4);
    const ones = new Float32Array(16).fill(1);
    expect(left.length).toBe(16);
    expect(right[0]).toBe(1);
    const blended = blendUpscale(
      [
        { x: 0, y: 0, pixels: zeros },
        { x: 2, y: 0, pixels: ones },
      ],
      width,
      4,
      channels,
      2,
      1,
    );
    expect(blended[0]).toBe(0);
    expect(blended[5]).toBe(1);
    expect(blended[2]).toBeGreaterThan(0);
    expect(blended[2]).toBeLessThan(1);
    expect(blended.every((value) => Number.isFinite(value))).toBe(true);
  });

  it("keeps the tie point and divides the pixel size by the scale", () => {
    const affine = windowAffine(100, 200, 300, 500, 20, 30, 4, 6);
    expect(affine.originX).toBeCloseTo(140);
    expect(affine.originY).toBeCloseTo(440);
    expect(affine.pixelX).toBeCloseTo(10);
    const scaled = scaledAffine(affine, UPSCALE_SCALE);
    expect(scaled.originX).toBe(affine.originX);
    expect(scaled.originY).toBe(affine.originY);
    expect(scaled.pixelX).toBeCloseTo(affine.pixelX / 4);
    expect(scaled.pixelY).toBeCloseTo(affine.pixelY / 4);
    expect(clipPixelWindow(0, 0, 1000, 800, 2000, 2000, 128)).toEqual({ left: 436, top: 336, width: 128, height: 128 });
    expect(centerWindow(50, 40, 128)).toEqual({ left: 0, top: 0, width: 50, height: 40 });
  });
});

describe("upscale radiometry", () => {
  it("scales Sentinel-2 and Landsat digital numbers into reflectance, and bytes into 0–1", () => {
    const unit = [new Float32Array([0, 5000, 10000])];
    scaleSamples(unit, "unit");
    expect(Array.from(unit[0]!)).toEqual([0, 0.5, 1]);
    const landsat = [new Float32Array([0, 10000])];
    scaleSamples(landsat, "landsat");
    expect(landsat[0]![0]).toBe(0);
    expect(landsat[0]![1]).toBeCloseTo(10000 * 0.0000275 - 0.2);
    const bytes = [new Float32Array([0, 255])];
    scaleSamples(bytes, "byte");
    expect(Array.from(bytes[0]!)).toEqual([0, 1]);
    const negative = [new Float32Array([-200, 0, 4000])];
    scaleSamples(negative, "unit");
    expect(negative[0]![0]).toBe(0);
    const offset = new Float32Array([0, 0.5, 1]);
    addBoaOffset(offset, -0.1);
    expect(offset[0]).toBe(0);
    expect(offset[1]).toBeCloseTo(0.4);
    expect(offset[2]).toBeCloseTo(0.9);
    const output = new Float32Array([-0.15, 0.4]);
    clampReflectanceFloor(output);
    expect(output[0]).toBe(0);
    expect(output[1]).toBeCloseTo(0.4);
  });

  it("drops a finished upscale after Clear aborts it", () => {
    const first = new AbortController();
    const second = new AbortController();
    expect(upscaleRequestOpen(first.signal, first.signal)).toBe(true);
    first.abort();
    expect(upscaleRequestOpen(first.signal, first.signal)).toBe(false);
    expect(upscaleRequestOpen(null, first.signal)).toBe(false);
    expect(upscaleRequestOpen(second.signal, first.signal)).toBe(false);
    expect(aoiExceedsUpscale([-97.2, 30.2, -97.0, 30.4], 10)).toBe(true);
    expect(aoiExceedsUpscale([-97.01, 30.2, -97.0, 30.21], 10)).toBe(false);
  });
});

describe("upscale GeoTIFF", () => {
  it("records the model, version, scale, bands, and the scaled georeferencing", async () => {
    const model = upscaleModelFor("sentinel-2");
    expect(model).not.toBeNull();
    const planar = new Float32Array(10 * 4 * 4);
    planar[0] = 0.25;
    const buffer = writeUpscaleGeotiff({
      planar,
      width: 4,
      height: 4,
      channels: 10,
      originX: 500000,
      originY: 4200000,
      pixelX: 2.5,
      pixelY: 2.5,
      epsg: 32614,
      model: model!,
      source: "S2A_scene",
    });
    const image = await (await fromArrayBuffer(buffer)).getImage();
    expect(image.getWidth()).toBe(4);
    expect(image.getSamplesPerPixel()).toBe(10);
    const citation = String(image.getGeoKeys()?.GTCitationGeoKey ?? "");
    expect(citation).toBe(upscaleCitation(model!));
    expect(citation).toContain("SEN2SR");
    expect(citation).toContain("SEN2SRLite");
    expect(citation).toContain("scale=4");
    expect(citation).toContain("B02");
    expect(citation).toContain("B8A");
    expect(citation).toContain("B12");
    expect(image.getGeoKeys()?.ProjectedCSTypeGeoKey).toBe(32614);
    const directory = image.getFileDirectory();
    const description = String((await directory.loadValue(270)) ?? "").replace(/\0+$/, "");
    expect(description).toBe(upscaleDescription(model!, "S2A_scene"));
    expect(description).toContain("bands=B4,B3,B2,B8,B5,B6,B7,B8A,B11,B12");
    expect(description).toContain("source=S2A_scene");
    expect(description).toContain("boa_add_offset=0");
    const metadata = String(await directory.loadValue("GDAL_METADATA"));
    expect(metadata).toContain('name="BOA_ADD_OFFSET"');
    expect(metadata).toContain(">0<");
    const scale = directory.getValue("ModelPixelScale") as number[];
    const tie = directory.getValue("ModelTiepoint") as number[];
    expect(scale[0]).toBeCloseTo(2.5);
    expect(scale[1]).toBeCloseTo(2.5);
    expect(tie[3]).toBeCloseTo(500000);
    expect(tie[4]).toBeCloseTo(4200000);
    const raster = await image.readRasters({ samples: [0] });
    expect(Number(raster[0]?.[0])).toBeCloseTo(0.25);
  });
});

describe("upscale padding and band order", () => {
  it("pads, reorders to B4 B3 B2 B8, and divides a display stretch", () => {
    const planar = new Float32Array([1, 2, 3, 4]);
    const padded = reflectPadPlanar(planar, 2, 2, 1, 1);
    expect(padded.length).toBe(16);
    expect(padded[5]).toBe(1);
    const ordered = reorderPlanar(new Float32Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]), 1, 1, SEN2_OUTPUT_INDEX);
    expect(Array.from(ordered)).toEqual([30, 20, 10, 70, 40, 50, 60, 80, 90, 100]);
    const stretched = new Float32Array([1, 2]);
    invertDisplayStretch(stretched);
    expect(stretched[0]).toBeCloseTo(0.1);
    expect(stretched[1]).toBeCloseTo(0.2);
    const cropped = cropPlanar(padded, 4, 4, 1, 1);
    expect(cropped.width).toBe(2);
    expect(Array.from(cropped.planar)).toEqual([1, 2, 3, 4]);
  });

  it("removes a 4×4 lattice and keeps the block mean", () => {
    const delta = [0.02, -0.01, 0.03, -0.04, 0.01, 0.02, -0.02, 0.01, -0.03, 0.04, -0.01, 0.02, -0.02, 0.01, -0.03, 0];
    const meanShift = delta.reduce((sum, value) => sum + value, 0) / 16;
    const centered = delta.map((value) => value - meanShift);
    const planar = new Float32Array(16);
    for (let index = 0; index < 16; index += 1) planar[index] = 0.25 + centered[index]!;
    const before = planar.reduce((sum, value) => sum + value, 0) / 16;
    removePhaseGrid(planar, 4, 4, 1, [[{ mean: 0.25, delta: centered }]]);
    expect(planar.reduce((sum, value) => sum + value, 0) / 16).toBeCloseTo(before);
    for (const value of planar) expect(value).toBeCloseTo(0.25);
  });
});
