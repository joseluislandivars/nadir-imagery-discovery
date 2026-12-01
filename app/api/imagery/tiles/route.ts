import { parseClipBBox } from "@/lib/downloads";
import { AreaError } from "@/lib/geo";
import { allow, clientKey, jsonError, proxyImage } from "@/lib/server/runtime";
import { tileUpstream } from "@/lib/server/search";
import { isCatalogId, isOamTileRoot, isSafeItemId, parseTileIndex } from "@/lib/urls";

const EMPTY_TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

export async function GET(request: Request) {
  if (!allow(`tile:${clientKey(request)}`, 700, 60_000)) {
    return jsonError("Too many map tiles. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item");
  const root = url.searchParams.get("root");
  const ext = url.searchParams.get("ext") ?? "";
  const tile = parseTileIndex(url.searchParams.get("z"), url.searchParams.get("x"), url.searchParams.get("y"));
  if (!isCatalogId(source) || !tile) return jsonError("That map tile is not valid.", 400);
  if (item && !isSafeItemId(item)) return jsonError("That scene id is not valid.", 400);
  if (root && !isOamTileRoot(root)) return jsonError("That aerial tile path is not valid.", 400);
  if (ext && !/^(png|jpe?g|webp)$/.test(ext)) return jsonError("That aerial tile type is not valid.", 400);
  try {
    const upstream = await tileUpstream(
      source,
      item,
      root,
      tile.z,
      tile.x,
      tile.y,
      request.signal,
      ext,
      parseClipBBox(url.searchParams.get("bbox")),
      url.searchParams.get("flat") === "1",
    );
    const image = await proxyImage(upstream, 2_000_000, request.signal);
    if (image.ok || image.status === 400) return image;
    return emptyTile();
  } catch (error) {
    if (error instanceof AreaError) return jsonError(error.message, 404);
    return emptyTile();
  }
}

function emptyTile(): Response {
  return new Response(EMPTY_TILE, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
