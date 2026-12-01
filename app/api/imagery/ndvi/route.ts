import { NDVI_SOURCES } from "@/lib/analysis";
import { bandPlan } from "@/lib/bands";
import { renderNdviPng } from "@/lib/server/ndvi-png";
import { sceneNdviGrid } from "@/lib/server/aoi-sample";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { readableAsset, sceneFeature } from "@/lib/server/search";
import type { BBox } from "@/lib/types";
import { isCatalogId, isSafeItemId } from "@/lib/urls";

export async function GET(request: Request) {
  if (!allow(`ndvi:${clientKey(request)}`, 30, 60_000)) {
    return jsonError("Too many NDVI previews. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  if (!isCatalogId(source) || !isSafeItemId(item) || !NDVI_SOURCES.has(source)) {
    return jsonError("That NDVI preview is not valid.", 400);
  }
  try {
    const feature = await sceneFeature(source, item, request.signal);
    const plan = bandPlan(source, feature?.assets);
    const bbox = numericBBox(feature?.bbox);
    if (!plan?.redHref || !plan.nirHref || !bbox) return transparent();
    const [redHref, nirHref] = await Promise.all([
      readableAsset(source, plan.redHref, request.signal),
      readableAsset(source, plan.nirHref, request.signal),
    ]);
    if (!redHref || !nirHref) return transparent();
    const grid = await sceneNdviGrid(bbox, redHref, nirHref, plan.scale, request.signal);
    if (!grid) return transparent();
    const png = renderNdviPng(grid.reds, grid.nirs, grid.width, grid.height, plan.scale);
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return transparent();
  }
}

function transparent(): Response {
  const png = renderNdviPng([], [], 1, 1, "unit");
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=60" },
  });
}

function numericBBox(value: number[] | undefined): BBox | null {
  if (!value || value.length < 4) return null;
  const [west, south, east, north] = value.map(Number);
  if (![west, south, east, north].every((part) => Number.isFinite(part))) return null;
  if (west == null || south == null || east == null || north == null) return null;
  return [west, south, east, north];
}
