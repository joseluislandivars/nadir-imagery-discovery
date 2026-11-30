import { AreaError } from "@/lib/geo";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { downloadUpstream } from "@/lib/server/search";
import { isCatalogId, isSafeAssetName, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function GET(request: Request) {
  if (!allow(`download:${clientKey(request)}`, 40, 60_000)) {
    return jsonError("Too many download links. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  const asset = url.searchParams.get("asset") ?? "";
  if (!isCatalogId(source) || !isSafeItemId(item) || !isSafeAssetName(asset)) {
    return jsonError("That download is not valid.", 400);
  }
  try {
    const target = await downloadUpstream(source, item, asset, request.signal);
    return Response.redirect(target, 302);
  } catch (error) {
    const message = error instanceof AreaError ? error.message : safeUpstreamError(error);
    return jsonError(message, 502);
  }
}
