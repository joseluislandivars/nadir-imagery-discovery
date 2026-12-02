import { nldasLand } from "@/lib/nldas-land";
import { addCalendarDays, chicagoCalendar, compareDays, dayOfYear, formatWea, type CalendarDay, type DayWeather } from "@/lib/wea";

const LY_PER_JOULE = 1 / 41840;
const INCHES_PER_METER = 1000 / 25.4;
const MILES_PER_MS_HOUR = 3.6 * 0.621371;

export type Era5Hour = {
  t2mK: number;
  d2mK: number;
  u10: number;
  v10: number;
  ssrd: number;
  tpM: number;
};

export type Era5Cell = { lat: number; lon: number };

export type WeatherReady = { nldas: boolean; era5: boolean };

/** Flip to true to show Download weather again. The download path stays in place. */
export const WEATHER_DOWNLOADS = false;

/** The weather button follows the source that can actually run: NLDAS on land, ERA5 elsewhere. */
export function showWeatherButton(lat: number, lon: number, ready: boolean | WeatherReady): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const flags = typeof ready === "boolean" ? { nldas: true, era5: ready } : ready;
  if (nldasLand(lat, lon)) return flags.nldas;
  return flags.era5;
}

/** Job URL from a CDS execution reply. The new API puts it on a monitor or self link, not only on jobID. */
export function cdsJobLocation(body: unknown, locationHeader: string | null): string | null {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const jobId = record.jobID ?? record.jobId;
    if (typeof jobId === "string" && /^[\w-]{1,80}$/.test(jobId)) {
      return `https://cds.climate.copernicus.eu/api/retrieve/v1/jobs/${jobId}`;
    }
    const links = record.links;
    if (Array.isArray(links)) {
      for (const rel of ["monitor", "self"]) {
        for (const link of links) {
          if (!link || typeof link !== "object") continue;
          const item = link as { rel?: unknown; href?: unknown };
          if (item.rel !== rel || typeof item.href !== "string") continue;
          const href = cdsHttps(item.href);
          if (href) return href;
        }
      }
    }
  }
  return locationHeader ? cdsHttps(locationHeader) : null;
}

function cdsHttps(value: string): string | null {
  try {
    const url = new URL(value, "https://cds.climate.copernicus.eu");
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.hostname !== "cds.climate.copernicus.eu") return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Nearest 0.25° ERA5 grid point. */
export function era5Cell(lat: number, lon: number): Era5Cell | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const snappedLat = round6(Math.round(lat / 0.25) * 0.25);
  let snappedLon = round6(Math.round(lon / 0.25) * 0.25);
  if (snappedLat > 90 || snappedLat < -90) return null;
  if (snappedLon > 180) snappedLon = 180;
  if (snappedLon < -180) snappedLon = -180;
  return { lat: snappedLat, lon: snappedLon };
}

/** North, west, south, east box that contains only this grid point. */
export function era5Area(cell: Era5Cell): [number, number, number, number] {
  const pad = 0.05;
  return [round6(cell.lat + pad), round6(cell.lon - pad), round6(cell.lat - pad), round6(cell.lon + pad)];
}

/** January 1 through five days ago, the lag of hourly ERA5. Null when that day is still last year. */
export function era5Span(now: number): { start: CalendarDay; end: CalendarDay } | null {
  const today = chicagoCalendar(now);
  const end = addCalendarDays(today, -5);
  const start = { year: today.year, month: 1, day: 1 };
  if (compareDays(end, start) < 0) return null;
  return { start, end };
}

export function era5Months(start: CalendarDay, end: CalendarDay): { year: string; month: string; days: string[] }[] {
  const groups: { year: string; month: string; days: string[] }[] = [];
  for (let day = start; compareDays(day, end) <= 0; day = addCalendarDays(day, 1)) {
    const year = String(day.year);
    const month = String(day.month).padStart(2, "0");
    const date = String(day.day).padStart(2, "0");
    const last = groups[groups.length - 1];
    if (!last || last.year !== year || last.month !== month) groups.push({ year, month, days: [date] });
    else last.days.push(date);
  }
  return groups;
}

export function era5Hours(): string[] {
  return Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
}

export function relativeHumidityFromDewpoint(t2mK: number, d2mK: number): number {
  const saturation = saturationVaporPa(t2mK);
  const vapor = saturationVaporPa(d2mK);
  if (!Number.isFinite(saturation) || saturation <= 0 || !Number.isFinite(vapor)) return 0;
  return Math.min(100, Math.max(0, (100 * vapor) / saturation));
}

export function era5HourUsable(sample: Era5Hour): boolean {
  return (
    sample.t2mK >= 180 &&
    sample.t2mK <= 340 &&
    sample.d2mK >= 180 &&
    sample.d2mK <= sample.t2mK + 1 &&
    Math.abs(sample.u10) <= 200 &&
    Math.abs(sample.v10) <= 200 &&
    sample.ssrd >= 0 &&
    sample.ssrd <= 5_000_000 &&
    sample.tpM >= 0 &&
    sample.tpM <= 0.5 &&
    [sample.t2mK, sample.d2mK, sample.u10, sample.v10, sample.ssrd, sample.tpM].every(Number.isFinite)
  );
}

export function aggregateEra5Day(samples: Era5Hour[]): Omit<DayWeather, "doy" | "month" | "day"> | null {
  if (samples.length === 0 || samples.some((sample) => !era5HourUsable(sample))) return null;
  let solar = 0;
  let rain = 0;
  let wind = 0;
  let rhSum = 0;
  let tmax = -Infinity;
  let tmin = Infinity;
  let rhMax = -Infinity;
  let rhMin = Infinity;
  for (const sample of samples) {
    const temperature = ((sample.t2mK - 273.15) * 9) / 5 + 32;
    tmax = Math.max(tmax, temperature);
    tmin = Math.min(tmin, temperature);
    solar += sample.ssrd * LY_PER_JOULE;
    rain += sample.tpM * INCHES_PER_METER;
    wind += Math.hypot(sample.u10, sample.v10) * MILES_PER_MS_HOUR;
    const humidity = relativeHumidityFromDewpoint(sample.t2mK, sample.d2mK);
    rhSum += humidity;
    rhMax = Math.max(rhMax, humidity);
    rhMin = Math.min(rhMin, humidity);
  }
  return { solar, tmax, tmin, rain, wind, rhMean: rhSum / samples.length, rhMax, rhMin };
}

export function era5Wea(year: number, days: { day: CalendarDay; samples: Era5Hour[] }[]): string | null {
  const rows: DayWeather[] = [];
  for (const entry of days) {
    const totals = aggregateEra5Day(entry.samples);
    if (!totals) return null;
    rows.push({ doy: dayOfYear(entry.day), month: entry.day.month, day: entry.day.day, ...totals });
  }
  if (rows.length === 0) return null;
  return formatWea(year, rows);
}

function saturationVaporPa(kelvin: number): number {
  const temperatureC = kelvin - 273.15;
  return 611.2 * Math.exp((17.67 * temperatureC) / (temperatureC + 243.5));
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
