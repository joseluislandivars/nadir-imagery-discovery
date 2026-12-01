import { describe, expect, it } from "vitest";
import { bboxPolygon, geometryContainsPoint } from "@/lib/geo";
import { sclCloudPercent } from "@/lib/scl-cloud";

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
});