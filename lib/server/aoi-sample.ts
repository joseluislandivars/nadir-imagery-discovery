import "server-only";

import { clearPercent, type MaskKind } from "@/lib/analysis";
import { geometryBBox, geometryContainsPoint } from "@/lib/geo";
import type { AreaGeometry } from "@/lib/types";
import { sampleCog } from "@/lib/server/cog";

export async function sampleAoi(
  geometry: AreaGeometry,
  bands: { maskHref: string | null; maskKind: MaskKind | null },
  signal?: AbortSignal,
): Promise<{ clear: number | null }> {
  if (!bands.maskHref || !bands.maskKind) return { clear: null };
  const mask = await sampleCog(bands.maskHref, geometryBBox(geometry), signal);
  if (!mask) return { clear: null };
  return { clear: clearPercent(mask.values, insideFlags(mask.lngs, mask.lats, geometry), bands.maskKind) };
}

function insideFlags(lngs: Float64Array, lats: Float64Array, geometry: AreaGeometry): boolean[] {
  const flags = new Array<boolean>(lngs.length);
  for (let index = 0; index < lngs.length; index += 1) {
    const lng = lngs[index] ?? 0;
    const lat = lats[index] ?? 0;
    flags[index] = Number.isFinite(lng) && Number.isFinite(lat) && geometryContainsPoint(geometry, lng, lat);
  }
  return flags;
}
