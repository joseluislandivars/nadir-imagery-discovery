import { AreaError } from "@/lib/geo";
import { NDVI_ENABLED, supportsNdvi } from "@/lib/ndvi";
import { renderNdviTile } from "@/lib/server/ndvi";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { isCatalogId, isSafeItemId, parseTileIndex } from "@/lib/urls";

export async function GET(request: Request) {
  if (!allow(`tile:${clientKey(request)}`, 700, 60_000)) {
    return jsonError("Too many map tiles. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  const tile = parseTileIndex(url.searchParams.get("z"), url.searchParams.get("x"), url.searchParams.get("y"));
  if (!NDVI_ENABLED) return jsonError("That download is not available.", 502);
  if (!isCatalogId(source) || !supportsNdvi(source) || !isSafeItemId(item) || !tile) {
    return jsonError("That map tile is not valid.", 400);
  }
  try {
    const png = await renderNdviTile(source, item, tile.z, tile.x, tile.y, request.signal);
    const empty = png.length < 120;
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": empty ? "public, max-age=3600" : "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const message = error instanceof AreaError ? error.message : "That download is not available.";
    return jsonError(message, 502);
  }
}
