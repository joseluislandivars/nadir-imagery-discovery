export const DATE_PRESETS = [
  { label: "90 days", days: 90 },
  { label: "1 year", years: 1 },
  { label: "3 years", years: 3 },
  { label: "5 years", years: 5 },
] as const;

export type DatePresetLabel = (typeof DATE_PRESETS)[number]["label"];

export function presetRange(preset: (typeof DATE_PRESETS)[number], now = new Date()): { from: string; to: string } {
  const end = new Date(now);
  const to = end.toISOString().slice(0, 10);
  if ("days" in preset) {
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - preset.days);
    return { from: start.toISOString().slice(0, 10), to };
  }
  const start = new Date(Date.UTC(end.getUTCFullYear() - preset.years, end.getUTCMonth(), end.getUTCDate()));
  return { from: start.toISOString().slice(0, 10), to };
}

export function activeDatePreset(dates: { from: string; to: string }, now = new Date()): DatePresetLabel | null {
  const match = DATE_PRESETS.find((preset) => {
    const range = presetRange(preset, now);
    return range.from === dates.from && range.to === dates.to;
  });
  return match?.label ?? null;
}

export function assessDateRange(
  from: string,
  to: string,
): { complete: false } | { complete: true; error: string | null } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { complete: false };
  if (from > to) return { complete: true, error: "The start date must be before the end date." };
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(span) || span > 3_650) return { complete: true, error: "Choose a date range of 10 years or less." };
  if (from < "1980-01-01" || to > "2100-01-01") {
    return { complete: true, error: "Those dates are outside the range Nadir can search." };
  }
  return { complete: true, error: null };
}

const UNDATED_SOURCES = new Set(["copernicus-dem"]);

/** Calendar day of a scene, from its timestamp or an 8-digit date in the item id. */
export function sceneDay(result: { acquiredAt: string | null; itemId?: string }): string | null {
  if (result.acquiredAt) {
    const day = result.acquiredAt.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  }
  const match = /(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/.exec(result.itemId ?? "");
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** Elevation tiles and provider links are not satellite passes. A dated scene must fall on from..to. */
export function sceneInDateRange(
  result: { sourceId: string; acquiredAt: string | null; itemId?: string; catalogLink?: boolean },
  from: string,
  to: string,
): boolean {
  if (result.catalogLink || UNDATED_SOURCES.has(result.sourceId)) return true;
  const day = sceneDay(result);
  if (!day) return true;
  return day >= from && day <= to;
}

/** STAC numberMatched counts the datetime query. Subtract passes that still arrived outside it. */
export function inRangeTotal(matched: number | null, dropped: number): number | null {
  if (matched == null) return null;
  return Math.max(0, matched - dropped);
}

/** A rejected polygon upload should not keep another polygon on the map. */
export function uploadRejectionClearsOutline(message: string): boolean {
  return /too large to search|spans too much of the globe|too many vertices/i.test(message);
}
