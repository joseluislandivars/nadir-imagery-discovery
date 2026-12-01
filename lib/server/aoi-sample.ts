import "server-only";

import { clearPercent, meanNdvi, type MaskKind, type ReflectanceScale } from "@/lib/analysis";
import { geometryBBox, geometryContainsPoint } from "@/lib/geo";
import type { AreaGeometry, BBox } from "@/lib/types";
import { sampleCog } from "@/lib/server/cog";

export async function sampleAoi(
  geometry: AreaGeometry,
  bands: {
    scale: ReflectanceScale;
    maskHref: string | null;
    maskKind: MaskKind | null;
    redHref: string | null;
    nirHref: string | null;
  },
  signal?: AbortSignal,
): Promise<{ clear: number | null; ndvi: number | null }> {
  const bbox = geometryBBox(geometry);
  const [mask, red, nir] = await Promise.all([
    bands.maskHref && bands.maskKind ? sampleCog(bands.maskHref, bbox, signal) : Promise.resolve(null),
    bands.redHref ? sampleCog(bands.redHref, bbox, signal) : Promise.resolve(null),
    bands.nirHref ? sampleCog(bands.nirHref, bbox, signal) : Promise.resolve(null),
  ]);
  const clear =
    mask && bands.maskKind
      ? clearPercent(mask.values, insideFlags(mask.lngs, mask.lats, geometry), bands.maskKind)
      : null;
  const ndvi =
    red && nir
      ? meanNdvi(red.values, aligned(nir.values, nir.lngs, red.lngs), insideFlags(red.lngs, red.lats, geometry), bands.scale)
      : null;
  return { clear, ndvi };
}

export async function sceneNdviGrid(
  bbox: BBox,
  redHref: string,
  nirHref: string,
  scale: ReflectanceScale,
  signal?: AbortSignal,
): Promise<{ reds: Float64Array; nirs: Float64Array; width: number; height: number } | null> {
  const [red, nir] = await Promise.all([sampleCog(redHref, bbox, signal), sampleCog(nirHref, bbox, signal)]);
  if (!red || !nir || red.values.length === 0) return null;
  const side = Math.max(1, Math.round(Math.sqrt(red.values.length)));
  return { reds: red.values, nirs: aligned(nir.values, nir.lngs, red.lngs), width: side, height: Math.ceil(red.values.length / side) };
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

/** Pair a second grid onto the first by nearest sample when the windows differ slightly. */
function aligned(values: Float64Array, fromLngs: Float64Array, toLngs: Float64Array): Float64Array {
  if (values.length === toLngs.length) return values;
  const next = new Float64Array(toLngs.length);
  for (let index = 0; index < toLngs.length; index += 1) {
    const source = Math.min(values.length - 1, Math.round((index / Math.max(1, toLngs.length - 1)) * Math.max(0, values.length - 1)));
    next[index] = values[Math.max(0, source)] ?? 0;
    void fromLngs;
  }
  return next;
}
