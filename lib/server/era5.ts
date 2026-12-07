import "server-only";

import { gunzipSync } from "node:zlib";
import JSZip from "jszip";
import { AreaError } from "@/lib/geo";
import {
  WEATHER_DOWNLOADS,
  cdsJobLocation,
  era5Area,
  era5Cell,
  era5Hours,
  era5Months,
  era5Span,
  era5Wea,
  type Era5Cell,
  type Era5Hour,
} from "@/lib/era5";
import { readEra5Netcdf } from "@/lib/era5-nc";
import { readSecret } from "@/lib/server/secrets";
import { addCalendarDays, compareDays, utcHoursOnChicagoDate, weatherFilename, type CalendarDay } from "@/lib/wea";

const USER_AGENT = "Nadir/1.0 (satellite imagery discovery)";
const CDS = "https://cds.climate.copernicus.eu/api/retrieve/v1";
const FILE_TTL_MS = 6 * 60 * 60 * 1000;

const monthMemory = new Map<string, Map<number, Era5Hour>>();
const fileMemory = new Map<string, { at: number; text: string; filename: string }>();
let acceptedToken: string | null | undefined;
let tokenDenied = false;

export function era5Configured(): boolean {
  return cdsCandidates().length > 0;
}

/** True only when CDS accepts one form of the key. A rejected key hides the button. */
export async function era5Accepted(): Promise<boolean> {
  if (!WEATHER_DOWNLOADS) return false;
  return (await workingToken()) != null;
}

export async function era5WeatherFile(lat: number, lon: number, signal: AbortSignal): Promise<{ filename: string; text: string }> {
  if (!WEATHER_DOWNLOADS) throw new AreaError("That download is not available.");
  const token = await workingToken();
  if (!token) throw new AreaError("That download is not available.");
  const cell = era5Cell(lat, lon);
  const span = era5Span(Date.now());
  if (!cell || !span) throw new AreaError("That download is not available.");
  const filename = weatherFilename(cell.lat, cell.lon, span.start.year);
  const cacheKey = `${cell.lat}:${cell.lon}:${span.end.year}-${span.end.month}-${span.end.day}`;
  const cached = fileMemory.get(cacheKey);
  if (cached && Date.now() - cached.at < FILE_TTL_MS) return { filename: cached.filename, text: cached.text };
  const hours = new Map<number, Era5Hour>();
  const parts = await mapLimit(era5Months(span.start, span.end), 4, (month) => monthHours(token, cell, month, signal));
  for (const part of parts) {
    for (const [stamp, sample] of part) hours.set(stamp, sample);
  }
  const days: { day: CalendarDay; samples: Era5Hour[] }[] = [];
  for (let day = span.start; compareDays(day, span.end) <= 0; day = addCalendarDays(day, 1)) {
    const samples: Era5Hour[] = [];
    for (const stamp of utcHoursOnChicagoDate(day.year, day.month, day.day)) {
      const sample = hours.get(stamp);
      if (!sample) throw new AreaError("That download is not available.");
      samples.push(sample);
    }
    days.push({ day, samples });
  }
  const text = era5Wea(span.start.year, days);
  if (!text) throw new AreaError("That download is not available.");
  fileMemory.set(cacheKey, { at: Date.now(), text, filename });
  if (fileMemory.size > 20) {
    const oldest = fileMemory.keys().next().value;
    if (oldest) fileMemory.delete(oldest);
  }
  return { filename, text };
}

function cdsCandidates(): string[] {
  const token = readSecret("CDS_API_KEY");
  if (!token) return [];
  const candidates = [token];
  const legacy = /^(\d+):(.+)$/.exec(token);
  const suffix = legacy?.[2]?.trim();
  if (suffix && suffix !== token) candidates.push(suffix);
  return candidates;
}

async function workingToken(): Promise<string | null> {
  if (!WEATHER_DOWNLOADS) return null;
  if (acceptedToken) return acceptedToken;
  if (tokenDenied) return null;
  const candidates = cdsCandidates();
  if (candidates.length === 0) return null;
  let denied = 0;
  for (const token of candidates) {
    const reply = await cdsCall(token, `${CDS}/jobs?limit=1`, { method: "GET" }, AbortSignal.timeout(8_000));
    if (reply.status === 200) {
      acceptedToken = token;
      return token;
    }
    if (reply.status === 401 || reply.status === 403) denied += 1;
  }
  if (denied === candidates.length) tokenDenied = true;
  return null;
}

async function monthHours(
  token: string,
  cell: Era5Cell,
  month: { year: string; month: string; days: string[] },
  signal: AbortSignal,
): Promise<Map<number, Era5Hour>> {
  const key = `${cell.lat}:${cell.lon}:${month.year}-${month.month}:${month.days.join(",")}`;
  const saved = monthMemory.get(key);
  if (saved) return saved;
  const job = await cdsCall(token, `${CDS}/processes/reanalysis-era5-single-levels/execution`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inputs: {
        product_type: ["reanalysis"],
        variable: [
          "2m_temperature",
          "2m_dewpoint_temperature",
          "10m_u_component_of_wind",
          "10m_v_component_of_wind",
          "surface_solar_radiation_downwards",
          "total_precipitation",
        ],
        year: [month.year],
        month: [month.month],
        day: month.days,
        time: era5Hours(),
        area: era5Area(cell),
        data_format: "netcdf",
        download_format: "unarchived",
      },
    }),
  }, signal);
  const jobUrl = cdsJobLocation(job.body, job.location);
  if (!jobUrl) throw new AreaError("That download is not available.");
  const deadline = Date.now() + 240_000;
  let status = typeof job.body?.status === "string" ? job.body.status : "accepted";
  while (status !== "successful") {
    if (status === "failed" || status === "rejected" || Date.now() > deadline) throw new AreaError("That download is not available.");
    await delay(3_000, signal);
    const update = await cdsCall(token, jobUrl, { method: "GET" }, signal);
    status = typeof update.body?.status === "string" ? update.body.status : "failed";
  }
  const results = await cdsCall(token, cdsResultsUrl(jobUrl), { method: "GET" }, signal);
  const href = findDownload(results.body);
  if (!href) throw new AreaError("That download is not available.");
  const bytes = await downloadBytes(token, href, signal);
  if (!bytes) throw new AreaError("That download is not available.");
  const parsed = await readEra5Netcdf(await netcdfBytes(bytes));
  if (!parsed || parsed.size === 0) throw new AreaError("That download is not available.");
  monthMemory.set(key, parsed);
  if (monthMemory.size > 40) {
    const oldest = monthMemory.keys().next().value;
    if (oldest) monthMemory.delete(oldest);
  }
  return parsed;
}

type CdsReply = { status: number; body: Record<string, unknown> | null; location: string | null };

async function cdsCall(token: string, url: string, init: RequestInit, signal: AbortSignal): Promise<CdsReply> {
  const headers = new Headers(init.headers);
  headers.set("PRIVATE-TOKEN", token);
  headers.set("Accept", "application/json");
  headers.set("User-Agent", USER_AGENT);
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, redirect: "manual", signal, cache: "no-store" });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return { status: 0, body: null, location: null };
  }
  const location = response.headers.get("location");
  if (response.status !== 200 && response.status !== 201 && response.status !== 202) {
    await response.body?.cancel();
    return { status: response.status, body: null, location };
  }
  try {
    return { status: response.status, body: (await response.json()) as Record<string, unknown>, location };
  } catch {
    return { status: response.status, body: null, location };
  }
}

function cdsResultsUrl(jobUrl: string): string {
  const url = new URL(jobUrl);
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/results")) url.pathname = `${url.pathname.replace(/\/$/, "")}/results`;
  return url.href;
}

async function mapLimit<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) continue;
      out[index] = await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

async function downloadBytes(token: string, href: string, signal: AbortSignal): Promise<Uint8Array | null> {
  let url = href;
  for (let hop = 0; hop < 4; hop += 1) {
    const headers = new Headers({ "User-Agent": USER_AGENT });
    if (hop === 0 && new URL(url).host === "cds.climate.copernicus.eu") headers.set("PRIVATE-TOKEN", token);
    let response: Response;
    try {
      response = await fetch(url, { headers, redirect: "manual", signal, cache: "no-store" });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      return null;
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      await response.body?.cancel();
      if (!next) return null;
      url = new URL(next, url).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return new Uint8Array(await response.arrayBuffer());
  }
  return null;
}

async function netcdfBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return new Uint8Array(gunzipSync(bytes));
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(bytes);
    const entry = Object.values(zip.files).find((file) => !file.dir && file.name.endsWith(".nc"));
    if (!entry) return bytes;
    return new Uint8Array(await entry.async("uint8array"));
  }
  return bytes;
}

function findDownload(value: unknown): string | null {
  const found: string[] = [];
  collectLinks(value, found);
  return found.find((href) => /\.(nc|zip|grib2?)(\?|$)/i.test(href)) ?? found[0] ?? null;
}

function collectLinks(value: unknown, found: string[]) {
  if (typeof value === "string") {
    if (value.startsWith("https://")) found.push(value);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) collectLinks(child, found);
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
      },
      { once: true },
    );
  });
}
