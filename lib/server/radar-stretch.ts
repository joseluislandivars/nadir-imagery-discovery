import "server-only";

import { readCached, writeCached, type Timed } from "@/lib/bounded-cache";
import type { BBox } from "@/lib/types";
import { RTC_FALLBACK_RESCALE, dBPercentileRescale, RADAR_EXPRESSION, rescaleList } from "@/lib/tiles";

const TTL = 10 * 60_000;
const LIMIT = 64;
const cache = new Map<string, Timed<string>>();
const rtcCache = new Map<string, Timed<string[]>>();

/** 2–98% stretch of RTC gamma0 in dB, over the AOI or the scene, not the whole world. */
export async function rtcStretch(item: string, bbox: BBox | null, signal?: AbortSignal): Promise<string[]> {
  const key = `${item}|${bbox ? bbox.map((value) => (Math.round(value * 100) / 100).toFixed(2)).join(",") : "scene"}`;
  const hit = readCached(rtcCache, key, Date.now(), TTL);
  if (hit) return hit;
  const rescale = await loadRtc(item, bbox, signal);
  writeCached(rtcCache, key, rescale, Date.now(), LIMIT);
  return rescale;
}

async function loadRtc(item: string, bbox: BBox | null, signal?: AbortSignal): Promise<string[]> {
  try {
    const params = new URLSearchParams({
      collection: "sentinel-1-rtc",
      item,
      expression: "10*log10(vv);10*log10(vh);10*log10(vv/vh)",
      max_size: "128",
      asset_as_band: "true",
    });
    params.append("assets", "vv");
    params.append("assets", "vh");
    if (bbox) params.set("bbox", bbox.join(","));
    const timeout = AbortSignal.timeout(12_000);
    const response = await fetch(`https://planetarycomputer.microsoft.com/api/data/v1/item/statistics?${params.toString()}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { "User-Agent": "Nadir/1.0" },
    });
    if (!response.ok) return [...RTC_FALLBACK_RESCALE];
    return rescaleList(await response.json(), RTC_FALLBACK_RESCALE);
  } catch {
    return [...RTC_FALLBACK_RESCALE];
  }
}

/** 2nd and 98th percentile of VV amplitude in dB. Cached per file. */
export async function radarSceneRescale(href: string, signal?: AbortSignal): Promise<string> {
  const hit = readCached(cache, href, Date.now(), TTL);
  if (hit) return hit;
  const rescale = await loadRescale(href, signal);
  writeCached(cache, href, rescale, Date.now(), LIMIT);
  return rescale;
}

async function loadRescale(href: string, signal?: AbortSignal): Promise<string> {
  try {
    const params = new URLSearchParams({
      url: href,
      expression: `where(b1>0,${RADAR_EXPRESSION},nan)`,
    });
    const timeout = AbortSignal.timeout(12_000);
    const response = await fetch(`https://titiler.xyz/cog/statistics?${params.toString()}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { "User-Agent": "Nadir/1.0" },
    });
    if (!response.ok) return "26,52";
    return dBPercentileRescale(await response.json());
  } catch {
    return "26,52";
  }
}
