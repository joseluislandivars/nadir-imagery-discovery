import "server-only";

import type { AreaGeometry } from "@/lib/types";

/**
 * Search keeps the catalog cloud percent. A per-pixel point-in-polygon over the
 * SCL mask runs on the request and blocks the server, so this does not read pixels.
 */
export async function sclCloudForHref(
  _item: string,
  _href: string,
  _geometry: AreaGeometry,
  _signal?: AbortSignal,
): Promise<number | null> {
  return null;
}
