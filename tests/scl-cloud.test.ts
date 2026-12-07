import { describe, expect, it } from "vitest";
import { CLIP_MAX_BANDS, CLIP_MAX_BYTES, CLIP_MAX_EDGE, clipWindowFits, s2ReflectanceBands } from "@/lib/clip-plan";
import { bboxPolygon, geometryContainsPoint } from "@/lib/geo";
import { SCL_MAX_SIDE, sclCloudPercent, sclSampleSize } from "@/lib/scl-cloud";

describe("Sentinel-2 SCL cloud", () => {
  it("counts only SCL 8, 9, and 10 over pixels that are not nodata", () => {
    const values = [0, 8, 4, 9, 10, 1, 6];
    const inside = values.map(() => true);
    expect(sclCloudPercent(values, inside)).toBe(50);
    expect(sclCloudPercent([4, 5, 6, 7, 11], inside)).toBe(0);
    expect(sclCloudPercent([0, 0, 0], [true, true, true])).toBeNull();
  });

  it("includes a pixel only when its center is inside the polygon", () => {
    const field = bboxPolygon([0, 0, 1, 1]);
    const centers: [number, number][] = [
      [0.5, 0.5],
      [1.05, 0.5],
    ];
    const values = [4, 9];
    const inside = centers.map(([lng, lat]) => geometryContainsPoint(field, lng, lat));
    expect(inside).toEqual([true, false]);
    expect(sclCloudPercent(values, inside)).toBe(0);
  });

  it("never samples more than a 64 by 64 SCL grid", () => {
    expect(sclSampleSize(1_000, 1_000)).toEqual({ width: SCL_MAX_SIDE, height: SCL_MAX_SIDE });
    expect(SCL_MAX_SIDE * SCL_MAX_SIDE).toBeLessThanOrEqual(4096);
    expect(sclSampleSize(20, 30)).toEqual({ width: 20, height: 30 });
    expect(sclSampleSize(0, 10)).toBeNull();
  });

  it("keeps one clip window and its interleaved bands inside 32 MB", () => {
    expect(clipWindowFits(CLIP_MAX_EDGE, CLIP_MAX_EDGE, 1)).toBe(true);
    expect(clipWindowFits(CLIP_MAX_EDGE, CLIP_MAX_EDGE, CLIP_MAX_BANDS)).toBe(false);
    expect(CLIP_MAX_EDGE * CLIP_MAX_EDGE * 4).toBeLessThanOrEqual(CLIP_MAX_BYTES);
    expect(clipWindowFits(CLIP_MAX_EDGE + 1, 16, 1)).toBe(false);
    expect(clipWindowFits(16, 16, CLIP_MAX_BANDS + 1)).toBe(false);
    expect(s2ReflectanceBands(true, true, 0).length).toBeLessThanOrEqual(CLIP_MAX_BANDS);
    expect(clipWindowFits(256, 256, s2ReflectanceBands(true, true, 0).length)).toBe(true);
  });
});