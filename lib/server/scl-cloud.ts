import "server-only";

import { aoiCacheKey, geometryBBox, geometryContainsPoint } from "@/lib/geo";
import { SCL_MAX_SIDE, sclCloudPercent } from "@/lib/scl-cloud";
import type { AreaGeometry } from "@/lib/types";
import { readNativeWindow } from "@/lib/server/cog";

const cache = new Map<string, { at: number; cloud: number }>();

/** SCL cloud percent for one Sentinel-2 scene and drawn area. Null means use the tile value. */
export async function sclCloudForHref(
  item: string,
  href: string,
  geometry: AreaGeometry,
  signal?: AbortSignal,
): Promise<number | null> {
  const key = `${item}|${aoiCacheKey(geometry)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.cloud;
  const mask = await readNativeWindow(href, geometryBBox(geometry), signal);
  if (!mask || mask.values.length > SCL_MAX_SIDE * SCL_MAX_SIDE) return null;
  const inside = new Array<boolean>(mask.values.length);
  for (let index = 0; index < mask.values.length; index += 1) {
    if (index > 0 && index % 256 === 0) await new Promise((resolve) => setImmediate(resolve));
    const lng = mask.lngs[index] ?? Number.NaN;
    const lat = mask.lats[index] ?? Number.NaN;
    inside[index] = Number.isFinite(lng) && Number.isFinite(lat) && geometryContainsPoint(geometry, lng, lat);
  }
  const cloud = sclCloudPercent(mask.values, inside);
  if (cloud == null) return null;
  cache.set(key, { at: Date.now(), cloud });
  if (cache.size > 400) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return cloud;
}
