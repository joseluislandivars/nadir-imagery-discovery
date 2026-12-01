import "server-only";

import { dBPercentileRescale, RADAR_EXPRESSION } from "@/lib/tiles";

const cache = new Map<string, { at: number; rescale: string }>();

/** 2nd and 98th percentile of VV amplitude in dB. Cached per file. */
export async function radarSceneRescale(href: string, signal?: AbortSignal): Promise<string> {
  const hit = cache.get(href);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rescale;
  const rescale = await loadRescale(href, signal);
  cache.set(href, { at: Date.now(), rescale });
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
