import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { getImageryItem } from "@/lib/server/search";
import { isCatalogId, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function GET(request: Request) {
  if (!allow(`item:${clientKey(request)}`, 60, 60_000)) {
    return jsonError("Too many scene lookups. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  if (!isCatalogId(source) || !isSafeItemId(item)) return jsonError("That scene id is not valid.", 400);
  try {
    const result = await getImageryItem(source, item, request.signal);
    if (!result) return jsonError("That scene is not in the catalogs Nadir searches.", 404);
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(safeUpstreamError(error), 502);
  }
}
