import { AOI_CLEAR_SOURCES } from "@/lib/analysis";
import { bandPlan } from "@/lib/bands";
import { validateAndCleanGeometry } from "@/lib/geo";
import { sampleAoi } from "@/lib/server/aoi-sample";
import { sclCloudForHref } from "@/lib/server/scl-cloud";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { readableAsset, sceneFeature } from "@/lib/server/search";
import { isCatalogId, isSafeItemId } from "@/lib/urls";

export async function POST(request: Request) {
  if (!allow(`aoi:${clientKey(request)}`, 40, 60_000)) {
    return jsonError("Too many area readings. Wait a moment and try again.", 429);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("The area reading was not valid JSON.", 400);
  }
  const record = body as { source?: unknown; item?: unknown; geometry?: unknown };
  const source = typeof record.source === "string" ? record.source : "";
  const item = typeof record.item === "string" ? record.item : "";
  if (!isCatalogId(source) || !isSafeItemId(item) || !AOI_CLEAR_SOURCES.has(source)) {
    return Response.json({ clear: null });
  }
  try {
    const geometry = validateAndCleanGeometry(record.geometry);
    const feature = await sceneFeature(source, item, request.signal);
    const plan = bandPlan(source, feature?.assets);
    if (!plan?.maskHref || !plan.maskKind) return Response.json({ clear: null, cloud: null });
    const maskHref = await readableAsset(source, plan.maskHref, request.signal);
    if (source === "sentinel-2" && maskHref) {
      const cloud = await sclCloudForHref(item, maskHref, geometry, request.signal);
      return Response.json({ clear: null, cloud });
    }
    const stats = await sampleAoi(geometry, { maskHref, maskKind: plan.maskKind }, request.signal);
    return Response.json(stats);
  } catch {
    return Response.json({ clear: null });
  }
}
