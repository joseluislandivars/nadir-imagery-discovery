import "server-only";

import { Agent } from "undici";
import { WEATHER_DOWNLOADS } from "@/lib/era5";
import { AreaError } from "@/lib/geo";
import { nldasLand } from "@/lib/nldas-land";
import { era5WeatherFile } from "@/lib/server/era5";
import { readSecret } from "@/lib/server/secrets";
import {
  addCalendarDays,
  aggregateDay,
  compareDays,
  coverageInterval,
  dayOfYear,
  formatWea,
  lastCompletePrefix,
  nldasCell,
  parseNldasAscii,
  sampleFromReading,
  type CalendarDay,
  type DayWeather,
  type HourSample,
  type NldasCell,
  utcHoursOnChicagoDate,
  utcHoursThrough,
  nextEarthdataUrl,
  weatherFilename,
  weatherSpan,
} from "@/lib/wea";

const USER_AGENT = "Nadir/1.0 (satellite imagery discovery)";
const earthdataAgent = new Agent({ connections: 48, pipelining: 1, keepAliveTimeout: 20_000 });
const COLLECTION = "C2033151148-GES_DISC";
const VARIABLES = ["Tair", "Qair", "PSurf", "Wind_E", "Wind_N", "Rainf", "SWdown"] as const;
const FILE_TTL_MS = 6 * 60 * 60 * 1000;

type CellOrder = "latlon" | "lonlat";

const hourMemory = new Map<string, HourSample>();
const fileMemory = new Map<string, { at: number; text: string; filename: string }>();
let sessionCookie = "";
let cellOrder: CellOrder = "latlon";
let orderChecked = false;
let coverageMemo: { key: string; end: CalendarDay; at: number } | null = null;

export async function weatherFile(lat: number, lon: number, signal: AbortSignal): Promise<{ filename: string; text: string }> {
  if (!WEATHER_DOWNLOADS) throw new AreaError("That download is not available.");
  if (!nldasLand(lat, lon)) return era5WeatherFile(lat, lon, signal);
  const token = earthdataToken();
  if (!token) throw new AreaError("That download is not available.");
  const cell = nldasCell(lat, lon);
  if (!cell) throw new AreaError("That download is not available.");
  const now = Date.now();
  const end = await resolveEnd(now, signal);
  const filename = weatherFilename(cell.lat, cell.lon, end.year);
  const cacheKey = `${cell.i}:${cell.j}:${end.year}-${end.month}-${end.day}`;
  const cached = fileMemory.get(cacheKey);
  if (cached && now - cached.at < FILE_TTL_MS) return { filename: cached.filename, text: cached.text };
  const span = weatherSpan(now);
  if (!span) throw new AreaError("That download is not available.");
  const hours = utcHoursThrough(span.start, end);
  const missing = hours.filter((ms) => !hourMemory.has(hourKey(cell, ms)));
  const firstHour = missing[0];
  if (firstHour != null) {
    await readHour(token, cell, firstHour, signal);
    await mapPool(missing.slice(1), 48, (ms) => readHour(token, cell, ms, signal));
  }
  const days: DayWeather[] = [];
  for (let day = span.start; compareDays(day, end) <= 0; day = addCalendarDays(day, 1)) {
    const samples = utcHoursOnChicagoDate(day.year, day.month, day.day).map((ms) => hourMemory.get(hourKey(cell, ms)));
    if (samples.some((sample) => !sample)) throw new AreaError("That download is not available.");
    const totals = aggregateDay(samples as HourSample[]);
    if (!totals) throw new AreaError("That download is not available.");
    days.push({ doy: dayOfYear(day), month: day.month, day: day.day, ...totals });
  }
  const text = formatWea(end.year, days);
  fileMemory.set(cacheKey, { at: Date.now(), text, filename });
  if (fileMemory.size > 20) {
    const oldest = fileMemory.keys().next().value;
    if (oldest) fileMemory.delete(oldest);
  }
  return { filename, text };
}

export function nldasConfigured(): boolean {
  return earthdataToken() != null;
}

function earthdataToken(): string | null {
  return readSecret("EARTHDATA_TOKEN");
}

async function resolveEnd(now: number, signal: AbortSignal): Promise<CalendarDay> {
  const span = weatherSpan(now);
  if (!span) throw new AreaError("That download is not available.");
  const key = `${span.end.year}-${span.end.month}-${span.end.day}`;
  if (coverageMemo && coverageMemo.key === key && now - coverageMemo.at < FILE_TTL_MS) return coverageMemo.end;
  const end = await lastCompletePrefix(span.start, span.end, (from, to) => cmrHits(from, to, signal));
  if (!end) throw new AreaError("That download is not available.");
  coverageMemo = { key, end, at: now };
  return end;
}

async function cmrHits(from: CalendarDay, to: CalendarDay, signal: AbortSignal): Promise<number> {
  const interval = coverageInterval(from, to);
  if (!interval) throw new AreaError("That download is not available.");
  const url = `https://cmr.earthdata.nasa.gov/search/granules.json?short_name=NLDAS_FORA0125_H&version=2.0&temporal=${interval.start},${interval.end}&page_size=0`;
  const response = await fetch(url, {
    signal,
    cache: "no-store",
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new AreaError("That download is not available.");
  }
  await response.body?.cancel();
  const hits = Number(response.headers.get("cmr-hits"));
  if (!Number.isFinite(hits)) throw new AreaError("That download is not available.");
  return hits;
}

async function readHour(token: string, cell: NldasCell, ms: number, signal: AbortSignal): Promise<HourSample> {
  const key = hourKey(cell, ms);
  const saved = hourMemory.get(key);
  if (saved) return saved;
  let sample = await readCell(token, cell, ms, cellOrder, signal);
  if (!sample && !orderChecked) {
    const other: CellOrder = cellOrder === "latlon" ? "lonlat" : "latlon";
    sample = await readCell(token, cell, ms, other, signal);
    if (sample) cellOrder = other;
  }
  orderChecked = true;
  if (!sample) throw new AreaError("That download is not available.");
  hourMemory.set(key, sample);
  if (hourMemory.size > 40_000) {
    const oldest = hourMemory.keys().next().value;
    if (oldest) hourMemory.delete(oldest);
  }
  return sample;
}

async function readCell(token: string, cell: NldasCell, ms: number, order: CellOrder, signal: AbortSignal): Promise<HourSample | null> {
  const when = new Date(ms);
  const year = when.getUTCFullYear();
  const month = String(when.getUTCMonth() + 1).padStart(2, "0");
  const day = String(when.getUTCDate()).padStart(2, "0");
  const hour = String(when.getUTCHours()).padStart(2, "0");
  const granule = `NLDAS_FORA0125_H.2.0:NLDAS_FORA0125_H.A${year}${month}${day}.${hour}00.020.nc`;
  const slice = order === "latlon" ? `[0:1:0][${cell.j}:1:${cell.j}][${cell.i}:1:${cell.i}]` : `[0:1:0][${cell.i}:1:${cell.i}][${cell.j}:1:${cell.j}]`;
  const query = VARIABLES.map((name) => `${name}${slice}`).join(",");
  const url = `https://opendap.earthdata.nasa.gov/collections/${COLLECTION}/granules/${encodeURIComponent(granule)}.ascii?${query}`;
  const response = await earthdataGet(url, token, signal);
  if (!response) return null;
  const text = await response.text();
  const reading = parseNldasAscii(text);
  return reading ? sampleFromReading(reading) : null;
}

async function earthdataGet(start: string, token: string, signal: AbortSignal): Promise<Response | null> {
  let current = start;
  for (let hop = 0; hop < 5; hop += 1) {
    const headers = new Headers();
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("Accept", "text/plain");
    headers.set("User-Agent", USER_AGENT);
    if (sessionCookie) headers.set("Cookie", sessionCookie);
    let response: Response;
    try {
      response = await fetch(current, {
        headers,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        ...({ dispatcher: earthdataAgent } as RequestInit),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      return null;
    }
    rememberCookies(response);
    if (response.status >= 300 && response.status < 400) {
      const next = nextEarthdataUrl(current, response.headers.get("location"));
      await response.body?.cancel();
      if (!next) return null;
      current = next;
      continue;
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      return null;
    }
    return response;
  }
  return null;
}

function rememberCookies(response: Response) {
  if (typeof response.headers.getSetCookie !== "function") return;
  const pairs = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.length > 0 && !/token/i.test(pair));
  if (pairs.length === 0) return;
  sessionCookie = pairs.join("; ").slice(0, 2_000);
}

function hourKey(cell: NldasCell, ms: number): string {
  return `${cell.i}:${cell.j}:${ms}`;
}

async function mapPool<T>(items: T[], limit: number, task: (item: T) => Promise<unknown>) {
  if (items.length === 0) return;
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await task(items[index] as T);
    }
  });
  await Promise.all(workers);
}
