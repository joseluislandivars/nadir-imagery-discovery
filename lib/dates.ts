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

/** A rejected polygon upload should not keep another polygon on the map. */
export function uploadRejectionClearsOutline(message: string): boolean {
  return /too large to search|spans too much of the globe|too many vertices/i.test(message);
}
