import type { ColorName } from "@/lib/geotiff-write";

export type ClipBand = {
  asset: string;
  description: string;
  color: ColorName;
  resample: "bilinear" | "nearest";
  scale: number;
  offset: number;
  units?: string;
};

export const CLIP_MAX_EDGE = 2048;
export const CLIP_MAX_BANDS = 12;
/** One interleaved output, counted as float32, plus the single band being copied. */
export const CLIP_MAX_BYTES = 32 * 1024 * 1024;

/** A download may hold one band window plus one interleaved buffer, never an open-ended stack. */
export function clipWindowFits(width: number, height: number, bands: number): boolean {
  if (width < 2 || height < 2 || width > CLIP_MAX_EDGE || height > CLIP_MAX_EDGE) return false;
  if (bands < 1 || bands > CLIP_MAX_BANDS) return false;
  return width * height * bands * 4 <= CLIP_MAX_BYTES;
}

/** BOA offset is −0.1 once the processing baseline reaches 04.00. */
export function boaOffset(baseline: unknown): number {
  const text = typeof baseline === "number" ? String(baseline) : typeof baseline === "string" ? baseline : "";
  const value = Number.parseFloat(text);
  return Number.isFinite(value) && value >= 4 ? -0.1 : 0;
}

/** Output order is B4, B3, B2, B8, then the optional 20 m bands and SCL. */
export function s2ReflectanceBands(edges: boolean, scl: boolean, offset: number): ClipBand[] {
  const spectral = (asset: string, description: string, color: ColorName): ClipBand => ({
    asset,
    description,
    color,
    resample: "bilinear",
    scale: 0.0001,
    offset,
  });
  const bands = [
    spectral("red", "B4", "Red"),
    spectral("green", "B3", "Green"),
    spectral("blue", "B2", "Blue"),
    spectral("nir", "B8", "Undefined"),
  ];
  if (edges) {
    bands.push(
      spectral("rededge1", "B5", "Undefined"),
      spectral("rededge2", "B6", "Undefined"),
      spectral("rededge3", "B7", "Undefined"),
      spectral("nir08", "B8A", "Undefined"),
      spectral("swir16", "B11", "Undefined"),
      spectral("swir22", "B12", "Undefined"),
    );
  }
  if (scl) {
    bands.push({ asset: "scl", description: "SCL", color: "Undefined", resample: "nearest", scale: 1, offset: 0 });
  }
  return bands;
}

export function hlsAreaBands(itemId: string): ClipBand[] {
  const nir = itemId.startsWith("HLS.L30.") ? "B05" : "B08";
  return [
    hls("B04", "Red", "Red"),
    hls("B03", "Green", "Green"),
    hls("B02", "Blue", "Blue"),
    hls(nir, "NIR", "Undefined"),
  ];
}

export function landsatAreaBands(): ClipBand[] {
  return [
    { asset: "red", description: "Red", color: "Red", resample: "bilinear", scale: 0.0000275, offset: -0.2 },
    { asset: "green", description: "Green", color: "Green", resample: "bilinear", scale: 0.0000275, offset: -0.2 },
    { asset: "blue", description: "Blue", color: "Blue", resample: "bilinear", scale: 0.0000275, offset: -0.2 },
    { asset: "nir08", description: "NIR", color: "Undefined", resample: "bilinear", scale: 0.0000275, offset: -0.2 },
  ];
}

function hls(asset: string, description: string, color: ColorName): ClipBand {
  return { asset, description, color, resample: "bilinear", scale: 0.0001, offset: 0 };
}
