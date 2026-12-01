import { NDVI_SOURCES } from "@/lib/analysis";
import { bandPlan } from "@/lib/bands";
import { validateAndCleanGeometry } from "@/lib/geo";
import { sampleAoi } from "@/lib/server/aoi-sample";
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
  if (!isCatalogId(source) || !isSafeItemId(item) || !NDVI_SOURCES.has(source)) {
    return Response.json({ clear: null, ndvi: null });
  }
  try {
    const geometry = validateAndCleanGeometry(record.geometry);
    const feature = await sceneFeature(source, item, request.signal);
    const plan = bandPlan(source, feature?.assets);
    if (!plan) return Response.json({ clear: null, ndvi: null });
    const [maskHref, redHref, nirHref] = await Promise.all([
      readableAsset(source, plan.maskHref ?? undefined, request.signal),
      readableAsset(source, plan.redHref ?? undefined, request.signal),
      readableAsset(source, plan.nirHref ?? undefined, request.signal),
    ]);
    const stats = await sampleAoi(
      geometry,
      { ...plan, maskHref, redHref, nirHref },
      request.signal,
    );
    return Response.json(stats);
  } catch {
    return Response.json({ clear: null, ndvi: null });
  }
}
