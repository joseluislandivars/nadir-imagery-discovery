import { allow, clientKey, jsonError, proxyImage } from "@/lib/server/runtime";
import { previewUpstream } from "@/lib/server/search";
import { AreaError } from "@/lib/geo";
import { isCatalogId, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function GET(request: Request) {
  if (!allow(`preview:${clientKey(request)}`, 180, 60_000)) {
    return jsonError("Too many preview requests. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  if (!isCatalogId(source) || !isSafeItemId(item)) return jsonError("That preview is not valid.", 400);
  try {
    const upstream = await previewUpstream(source, item, request.signal);
    return proxyImage(upstream, 2_000_000, request.signal);
  } catch (error) {
    const message = error instanceof AreaError ? error.message : safeUpstreamError(error);
    return jsonError(message, 502);
  }
}
