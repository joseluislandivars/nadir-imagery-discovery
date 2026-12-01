export type HlsKind = "L30" | "S30";

export type HlsExtras = {
  coastal: boolean;
  cirrus: boolean;
  rededge: boolean;
  vapor: boolean;
  fmask: boolean;
  thermal: boolean;
};

export const HLS_L30_CORE = ["B02", "B03", "B04", "B05", "B06", "B07"] as const;
export const HLS_S30_CORE = ["B02", "B03", "B04", "B08", "B8A", "B11", "B12"] as const;
export const HLS_THERMAL = ["B10", "B11"] as const;

const SPECTRAL_ORDER = ["B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B09", "B10", "B11", "B12"];

export function hlsKind(itemId: string): HlsKind {
  return itemId.startsWith("HLS.L30.") ? "L30" : "S30";
}

export function emptyHlsExtras(): HlsExtras {
  return { coastal: false, cirrus: false, rededge: false, vapor: false, fmask: false, thermal: false };
}

export function hlsExtrasFromParams(params: URLSearchParams): HlsExtras {
  const on = (key: string) => params.get(key) === "1";
  return { coastal: on("coastal"), cirrus: on("cirrus"), rededge: on("rededge"), vapor: on("vapor"), fmask: on("fmask"), thermal: on("thermal") };
}

/** Core bands, plus the optional reflectance bands that share the 30 m scale. */
export function hlsStackBands(kind: HlsKind, extras: HlsExtras): string[] {
  const selected = new Set<string>(kind === "L30" ? HLS_L30_CORE : HLS_S30_CORE);
  if (extras.coastal) selected.add("B01");
  if (kind === "L30" && extras.cirrus) selected.add("B09");
  if (kind === "S30" && extras.rededge) {
    selected.add("B05");
    selected.add("B06");
    selected.add("B07");
  }
  if (kind === "S30" && extras.vapor) selected.add("B09");
  if (kind === "S30" && extras.cirrus) selected.add("B10");
  return SPECTRAL_ORDER.filter((band) => selected.has(band));
}

export function hlsBandToken(bands: readonly string[]): string {
  const parts: string[] = [];
  let index = 0;
  while (index < bands.length) {
    const start = bands[index] ?? "";
    let end = index;
    while (end + 1 < bands.length && consecutive(bands[end] ?? "", bands[end + 1] ?? "")) end += 1;
    const last = bands[end] ?? start;
    parts.push(end === index ? start : `${start}-${last}`);
    index = end + 1;
  }
  return parts.join("_");
}

export function hlsFilename(itemId: string, bands: readonly string[], area: boolean): string {
  const stem = itemId.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "scene";
  return `${stem}_${hlsBandToken(bands)}${area ? "_area" : ""}.tif`;
}

export function hlsHref(base: string | null, extras: HlsExtras, part?: "fmask" | "thermal"): string | null {
  if (!base || !base.startsWith("/api/")) return null;
  const url = new URL(base, "https://nadir.local");
  for (const key of ["coastal", "cirrus", "rededge", "vapor", "fmask", "thermal", "part"] as const) url.searchParams.delete(key);
  if (part) {
    url.searchParams.set("part", part);
    return `${url.pathname}?${url.searchParams.toString()}`;
  }
  if (extras.coastal) url.searchParams.set("coastal", "1");
  if (extras.cirrus) url.searchParams.set("cirrus", "1");
  if (extras.rededge) url.searchParams.set("rededge", "1");
  if (extras.vapor) url.searchParams.set("vapor", "1");
  return `${url.pathname}?${url.searchParams.toString()}`;
}

export function matchAsset<T>(assets: Record<string, T> | undefined, name: string): T | undefined {
  if (!assets) return undefined;
  if (assets[name]) return assets[name];
  const wanted = name.toLowerCase();
  const key = Object.keys(assets).find((item) => item.toLowerCase() === wanted);
  return key ? assets[key] : undefined;
}

export function isHlsReflectanceAsset(asset: string): boolean {
  return /^b(?:0[1-9]|1[0-2]|8a)$/i.test(asset);
}

export function hlsColor(band: string): "Red" | "Green" | "Blue" | "Undefined" {
  if (band === "B04") return "Red";
  if (band === "B03") return "Green";
  if (band === "B02") return "Blue";
  return "Undefined";
}

function consecutive(left: string, right: string): boolean {
  const a = bandNumber(left);
  const b = bandNumber(right);
  return a != null && b != null && b === a + 1;
}

function bandNumber(band: string): number | null {
  const match = /^B(\d{2})$/.exec(band);
  return match ? Number(match[1]) : null;
}
