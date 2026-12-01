/** NLDAS-2 primary forcing grid and the fixed-width daily .wea file. */

export const NLDAS_LON0 = -124.9375;
export const NLDAS_LAT0 = 25.0625;
export const NLDAS_RES = 0.125;
export const NLDAS_NLON = 464;
export const NLDAS_NLAT = 224;

const LY_PER_WM2_HOUR = 0.08604;
const INCHES_PER_MM = 1 / 25.4;
const MILES_PER_MS_HOUR = 3.6 * 0.621371;

export type CalendarDay = { year: number; month: number; day: number };

export type NldasCell = { i: number; j: number; lat: number; lon: number };

export type HourSample = {
  tairK: number;
  qair: number;
  psurfPa: number;
  windEast: number;
  windNorth: number;
  rainMm: number;
  swDown: number;
};

export type DayWeather = {
  doy: number;
  month: number;
  day: number;
  solar: number;
  tmax: number;
  tmin: number;
  rain: number;
  wind: number;
  rhMean: number;
  rhMax: number;
  rhMin: number;
};

const chicagoParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

const chicagoHourLists = new Map<string, number[]>();

export function nldasCell(lat: number, lon: number): NldasCell | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const i = Math.round((lon - NLDAS_LON0) / NLDAS_RES);
  const j = Math.round((lat - NLDAS_LAT0) / NLDAS_RES);
  if (i < 0 || i >= NLDAS_NLON || j < 0 || j >= NLDAS_NLAT) return null;
  return {
    i,
    j,
    lon: roundGrid(NLDAS_LON0 + i * NLDAS_RES),
    lat: roundGrid(NLDAS_LAT0 + j * NLDAS_RES),
  };
}

/** Accept lon or lng. A missing longitude is not zero. */
export function weatherPoint(params: { get(name: string): string | null }): { lat: number; lon: number } | null {
  const latText = params.get("lat");
  const lonText = params.get("lon") ?? params.get("lng");
  if (latText == null || lonText == null || latText.trim() === "" || lonText.trim() === "") return null;
  const lat = Number(latText);
  const lon = Number(lonText);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export function weatherFilename(lat: number, lon: number, year: number): string {
  return `nadir_weather_${lat.toFixed(4)}_${lon.toFixed(4)}_${year}.wea`;
}

export function fahrenheitFromKelvin(kelvin: number): number {
  return ((kelvin - 273.15) * 9) / 5 + 32;
}

/** Relative humidity from specific humidity (kg/kg), pressure (Pa), and temperature (K). */
export function relativeHumidity(qair: number, psurfPa: number, tairK: number): number {
  const temperatureC = tairK - 273.15;
  const vapor = (qair * psurfPa) / (0.622 + 0.378 * qair);
  const saturation = 611.2 * Math.exp((17.67 * temperatureC) / (temperatureC + 243.5));
  if (!Number.isFinite(vapor) || !Number.isFinite(saturation) || saturation <= 0) return 0;
  return Math.min(100, Math.max(0, (100 * vapor) / saturation));
}

export function hourUsable(sample: HourSample): boolean {
  return (
    sample.tairK >= 180 &&
    sample.tairK <= 340 &&
    sample.qair >= 0 &&
    sample.qair <= 0.1 &&
    sample.psurfPa >= 40_000 &&
    sample.psurfPa <= 110_000 &&
    Math.abs(sample.windEast) <= 200 &&
    Math.abs(sample.windNorth) <= 200 &&
    sample.rainMm >= 0 &&
    sample.rainMm <= 500 &&
    sample.swDown >= 0 &&
    sample.swDown <= 1_500 &&
    [sample.tairK, sample.qair, sample.psurfPa, sample.windEast, sample.windNorth, sample.rainMm, sample.swDown].every(Number.isFinite)
  );
}

export function aggregateDay(samples: HourSample[]): Omit<DayWeather, "doy" | "month" | "day"> | null {
  if (samples.length === 0 || samples.some((sample) => !hourUsable(sample))) return null;
  let solar = 0;
  let rain = 0;
  let wind = 0;
  let rhSum = 0;
  let tmax = -Infinity;
  let tmin = Infinity;
  let rhMax = -Infinity;
  let rhMin = Infinity;
  for (const sample of samples) {
    const temperature = fahrenheitFromKelvin(sample.tairK);
    tmax = Math.max(tmax, temperature);
    tmin = Math.min(tmin, temperature);
    solar += sample.swDown * LY_PER_WM2_HOUR;
    rain += sample.rainMm * INCHES_PER_MM;
    wind += Math.hypot(sample.windEast, sample.windNorth) * MILES_PER_MS_HOUR;
    const humidity = relativeHumidity(sample.qair, sample.psurfPa, sample.tairK);
    rhSum += humidity;
    rhMax = Math.max(rhMax, humidity);
    rhMin = Math.min(rhMin, humidity);
  }
  return { solar, tmax, tmin, rain, wind, rhMean: rhSum / samples.length, rhMax, rhMin };
}

export function formatWea(year: number, days: DayWeather[]): string {
  const header = `${padInt(year, 13)}${padInt(0, 8)}${padInt(0, 8)}${padInt(0, 8)}${padInt(0, 8)}\r\n`;
  const rows = days.map((day) => {
    const date = `'${String(day.month).padStart(2, "0")}/${String(day.day).padStart(2, "0")}'`.padStart(9, " ");
    const values = [day.solar, day.tmax, day.tmin, day.rain, day.wind, day.rhMean, day.rhMax, day.rhMin, 0, 0, 0];
    return `${padInt(day.doy, 5)}${date}${values.map((value) => value.toFixed(2).padStart(8, " ")).join("")}\r\n`;
  });
  return header + rows.join("");
}

const NLDAS_NAMES = ["Tair", "Qair", "PSurf", "Wind_E", "Wind_N", "Rainf", "SWdown"] as const;

export function parseNldasAscii(text: string): Record<(typeof NLDAS_NAMES)[number], number> | null {
  const values = new Map<string, number>();
  let current: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const header = /^(?:[\w%.]*\.)?(Tair|Qair|PSurf|Wind_E|Wind_N|Rainf|SWdown)\b/.exec(line.trim());
    if (header?.[1]) {
      current = header[1];
      const inline = /,\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)\s*$/.exec(line);
      if (inline?.[1]) values.set(current, Number(inline[1]));
      continue;
    }
    if (!current || values.has(current)) continue;
    const data = /^\s*(?:\[\d+\])+\s*,?\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)\s*$/.exec(line);
    if (data?.[1]) values.set(current, Number(data[1]));
  }
  const reading = {} as Record<(typeof NLDAS_NAMES)[number], number>;
  for (const name of NLDAS_NAMES) {
    const value = values.get(name);
    if (value == null || !Number.isFinite(value)) return null;
    reading[name] = value;
  }
  return reading;
}

export function sampleFromReading(reading: Record<(typeof NLDAS_NAMES)[number], number>): HourSample | null {
  const sample: HourSample = {
    tairK: reading.Tair,
    qair: reading.Qair,
    psurfPa: reading.PSurf,
    windEast: reading.Wind_E,
    windNorth: reading.Wind_N,
    rainMm: reading.Rainf,
    swDown: reading.SWdown,
  };
  return hourUsable(sample) ? sample : null;
}

export function chicagoCalendar(ms: number): CalendarDay & { hour: number } {
  const parts = chicagoParts.formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  let hour = pick("hour");
  if (hour === 24) hour = 0;
  return { year: pick("year"), month: pick("month"), day: pick("day"), hour };
}

export function addCalendarDays(day: CalendarDay, delta: number): CalendarDay {
  const utc = new Date(Date.UTC(day.year, day.month - 1, day.day + delta));
  return { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() };
}

export function compareDays(a: CalendarDay, b: CalendarDay): number {
  return Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day);
}

export function dayOfYear(day: CalendarDay): number {
  return Math.round((Date.UTC(day.year, day.month - 1, day.day) - Date.UTC(day.year, 0, 1)) / 86_400_000) + 1;
}

/** Jan 1 through yesterday in America/Chicago, or null on January 1. */
export function weatherSpan(now: number): { start: CalendarDay; end: CalendarDay } | null {
  const today = chicagoCalendar(now);
  const yesterday = addCalendarDays(today, -1);
  if (yesterday.year !== today.year) return null;
  return { start: { year: today.year, month: 1, day: 1 }, end: yesterday };
}

export function utcHoursOnChicagoDate(year: number, month: number, day: number): number[] {
  const key = `${year}-${month}-${day}`;
  const cached = chicagoHourLists.get(key);
  if (cached) return cached;
  const start = Date.UTC(year, month - 1, day - 1, 0, 0, 0);
  const end = Date.UTC(year, month - 1, day + 1, 12, 0, 0);
  const hours: number[] = [];
  for (let ms = start; ms <= end; ms += 3_600_000) {
    const local = chicagoCalendar(ms);
    if (local.year === year && local.month === month && local.day === day) hours.push(ms);
  }
  chicagoHourLists.set(key, hours);
  return hours;
}

export function hoursInRange(from: CalendarDay, to: CalendarDay): number {
  let total = 0;
  for (let day = from; compareDays(day, to) <= 0; day = addCalendarDays(day, 1)) {
    total += utcHoursOnChicagoDate(day.year, day.month, day.day).length;
  }
  return total;
}

export function utcHoursThrough(from: CalendarDay, to: CalendarDay): number[] {
  const hours: number[] = [];
  for (let day = from; compareDays(day, to) <= 0; day = addCalendarDays(day, 1)) {
    hours.push(...utcHoursOnChicagoDate(day.year, day.month, day.day));
  }
  return hours;
}

export function coverageInterval(from: CalendarDay, to: CalendarDay): { start: string; end: string } | null {
  const first = utcHoursOnChicagoDate(from.year, from.month, from.day)[0];
  const last = utcHoursOnChicagoDate(to.year, to.month, to.day).at(-1);
  if (first == null || last == null) return null;
  return { start: new Date(first).toISOString(), end: new Date(last + 3_600_000 - 1).toISOString() };
}

/** Latest day D such that every Chicago day from start through D has exactly its hourly count. */
export async function lastCompletePrefix(
  start: CalendarDay,
  end: CalendarDay,
  hits: (from: CalendarDay, to: CalendarDay) => Promise<number>,
): Promise<CalendarDay | null> {
  if (compareDays(start, end) > 0) return null;
  const span = Math.round((Date.UTC(end.year, end.month - 1, end.day) - Date.UTC(start.year, start.month - 1, start.day)) / 86_400_000);
  let lo = 0;
  let hi = span;
  let best: CalendarDay | null = null;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = addCalendarDays(start, mid);
    const found = await hits(start, candidate);
    if (found === hoursInRange(start, candidate)) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/** Next hop for an Earthdata login redirect, or null when the target is not that service. */
export function nextEarthdataUrl(current: string, location: string | null): string | null {
  if (!location) return null;
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return null;
  }
  if (next.protocol !== "https:" || next.username || next.password) return null;
  const host = next.hostname.toLowerCase();
  if (host !== "earthdata.nasa.gov" && !host.endsWith(".earthdata.nasa.gov")) return null;
  return next.toString();
}

function roundGrid(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function padInt(value: number, width: number): string {
  return String(Math.trunc(value)).padStart(width, " ");
}
