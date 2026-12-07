import { hlsKind } from "@/lib/hls";
import type { BBox } from "@/lib/types";

export type NdviSpec = {
  red: string;
  nir: string;
  scale: number;
  offset: number;
  nodata: number;
};

/** Flip to true to show NDVI again. The calculation stays in place. */
export const NDVI_ENABLED = false;

export function supportsNdvi(sourceId: string): boolean {
  return sourceId === "sentinel-2" || sourceId === "hls" || sourceId === "landsat";
}

/** Sentinel-2 Collection 1 applies BOA_ADD_OFFSET −0.1. HLS L30 NIR is B05; S30 NIR is B08. */
export function ndviSpec(sourceId: string, itemId: string): NdviSpec | null {
  if (sourceId === "sentinel-2") return { red: "red", nir: "nir", scale: 0.0001, offset: -0.1, nodata: 0 };
  if (sourceId === "landsat") return { red: "red", nir: "nir08", scale: 0.0000275, offset: -0.2, nodata: 0 };
  if (sourceId === "hls") return { red: "B04", nir: hlsKind(itemId) === "L30" ? "B05" : "B08", scale: 0.0001, offset: 0, nodata: -9999 };
  return null;
}

export function reflectance(dn: number, spec: NdviSpec): number | null {
  if (!Number.isFinite(dn) || dn === spec.nodata) return null;
  const value = dn * spec.scale + spec.offset;
  return Number.isFinite(value) ? value : null;
}

export function ndviValue(red: number | null, nir: number | null): number | null {
  if (red == null || nir == null) return null;
  const sum = nir + red;
  if (sum === 0) return null;
  const value = (nir - red) / sum;
  if (!Number.isFinite(value)) return null;
  return Math.max(-1, Math.min(1, value));
}

/** Red through yellow to green. Missing samples stay transparent. */
export function ndviColor(value: number | null): [number, number, number, number] {
  if (value == null || !Number.isFinite(value)) return [0, 0, 0, 0];
  const t = (Math.min(1, Math.max(-1, value)) + 1) / 2;
  const stops: [number, number, number, number][] = [
    [0, 165, 38, 38],
    [0.5, 240, 200, 40],
    [1, 32, 140, 56],
  ];
  let left = stops[0] ?? [0, 165, 38, 38];
  let right = stops[2] ?? [1, 32, 140, 56];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const start = stops[index];
    const end = stops[index + 1];
    if (start && end && t >= start[0] && t <= end[0]) {
      left = start;
      right = end;
      break;
    }
  }
  const span = right[0] - left[0] || 1;
  const mix = (t - left[0]) / span;
  return [
    Math.round(left[1] + (right[1] - left[1]) * mix),
    Math.round(left[2] + (right[2] - left[2]) * mix),
    Math.round(left[3] + (right[3] - left[3]) * mix),
    255,
  ];
}

export function xyzBounds(z: number, x: number, y: number): BBox {
  const n = 2 ** z;
  const lon = (column: number) => (column / n) * 360 - 180;
  const lat = (row: number) => {
    const mercator = Math.PI * (1 - (2 * row) / n);
    return (180 / Math.PI) * Math.atan(Math.sinh(mercator));
  };
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}
