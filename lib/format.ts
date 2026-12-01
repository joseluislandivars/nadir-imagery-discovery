export function formatResolutionMeters(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters) || meters <= 0) return "Not provided";
  if (meters >= 100) return `${Math.round(meters)} m`;
  if (meters >= 10) {
    const rounded = Math.round(meters * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded.toFixed(0)} m` : `${rounded.toFixed(1)} m`;
  }
  if (meters >= 1) {
    const rounded = Math.round(meters * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded.toFixed(0)} m` : `${rounded.toFixed(1)} m`;
  }
  return `${(Math.round(meters * 100) / 100).toFixed(2)} m`;
}

/** Same rounding the cloud label uses: tenths under 10%, whole percent otherwise. */
export function displayedCloudPercent(value: number): number {
  const clamped = Math.max(0, Math.min(100, value));
  if (clamped < 10) return Math.round(clamped * 10) / 10;
  return Math.round(clamped);
}

/** Highest catalog cloud cover that still displays as within the slider. */
export function cloudSearchCeiling(max: number): number {
  if (max >= 100) return 100;
  if (max < 10) return Math.min(100, max + 0.049);
  return Math.min(100, max + 0.49);
}

export function formatCloudCover(value: number | null | undefined, applicable: boolean): string {
  if (!applicable) return "Not applicable";
  if (value == null || !Number.isFinite(value)) return "Not provided";
  const shown = displayedCloudPercent(value);
  if (shown < 10 && !Number.isInteger(shown)) return `${shown.toFixed(1)}%`;
  return `${shown.toFixed(0)}%`;
}

const SPANISH_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const PORTUGUESE_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function formatAcquired(iso: string | null | undefined, showTime: boolean, locale: "en" | "es" | "pt" = "en"): string {
  if (!iso) return "Not provided";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Not provided";
  if (locale === "es" || locale === "pt") {
    const months = locale === "pt" ? PORTUGUESE_MONTHS : SPANISH_MONTHS;
    const datePart = `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
    if (!showTime) return datePart;
    const hour = String(date.getUTCHours()).padStart(2, "0");
    const minute = String(date.getUTCMinutes()).padStart(2, "0");
    return `${datePart}, ${hour}:${minute} UTC`;
  }
  if (!showTime) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

/** Grouped number. Spanish uses a dot for thousands and a comma for the fraction, as in 12.086,38. */
export function formatGroupedNumber(value: number, digits: number, locale: "en" | "es" | "pt" = "en"): string {
  const sign = value < 0 ? "-" : "";
  const [whole, fraction] = Math.abs(value).toFixed(digits).split(".");
  const grouped = (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, locale === "en" ? "," : ".");
  if (!fraction || digits <= 0) return `${sign}${grouped}`;
  return `${sign}${grouped}${locale === "en" ? "." : ","}${fraction}`;
}

export function formatAreaKm2(km2: number, locale: "en" | "es" | "pt" = "en"): string {
  if (!Number.isFinite(km2) || km2 < 0) return "Not provided";
  const wholeMeters = Math.round(km2 * 1_000_000);
  if (wholeMeters < 10_000) return `${formatGroupedNumber(wholeMeters, 0, locale)} m²`;
  if (wholeMeters < 1_000_000) return `${formatGroupedNumber(wholeMeters / 10_000, 2, locale)} ha`;
  const digits = km2 < 10 ? 3 : 2;
  return `${formatGroupedNumber(km2, digits, locale)} km²`;
}

export function formatBytes(size: number | null): string | null {
  if (size == null || !Number.isFinite(size) || size <= 0) return null;
  if (size < 1024) return `${Math.round(size)} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatPointLabel(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export function areaChipLabel(kind: "area" | "point" | "polygon", placeLabel: string | null, areaLabel: string): string {
  if (kind === "point") return placeLabel ?? "Location";
  return `${placeLabel ?? "Search area"} · ${areaLabel}`;
}

export function formatCoordinates(lat: number, lng: number): string {
  const latHem = lat >= 0 ? "N" : "S";
  const lngHem = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(5)}° ${latHem}, ${Math.abs(lng).toFixed(5)}° ${lngHem}`;
}

export function defaultDateRange(now = new Date()): { from: string; to: string } {
  const to = now.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(now.getUTCFullYear() - 3, now.getUTCMonth(), now.getUTCDate()));
  return { from: start.toISOString().slice(0, 10), to };
}

export function mediaTypeLabel(type: string | null): string | null {
  if (!type) return null;
  const lower = type.toLowerCase();
  if (lower.includes("tiff") || lower.includes("geotiff")) return "GeoTIFF";
  if (lower.includes("jpeg") || lower.includes("jpg")) return "JPEG";
  if (lower.includes("png")) return "PNG";
  if (lower.includes("jp2")) return "JPEG 2000";
  return null;
}
