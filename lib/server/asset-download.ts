import "server-only";

import { DownloadError, attachmentFilename, contentDisposition, downloadResponse, openAllowedDownload, safeRangeHeader } from "@/lib/download";
import { CLIP_SOURCES, parseClipBBox } from "@/lib/downloads";
import { AreaError } from "@/lib/geo";
import { clipCog } from "@/lib/server/clip-cog";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { resolveDownloadTarget } from "@/lib/server/search";
import { isCatalogId, isSafeAssetName, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function handleAssetDownload(request: Request): Promise<Response> {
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
  const clip = url.searchParams.get("clip") === "1";
  const bbox = parseClipBBox(url.searchParams.get("bbox"));
  if (clip && (!bbox || !CLIP_SOURCES.has(source))) return jsonError("That download is not valid.", 400);
  try {
    const href = await resolveDownloadTarget(source, item, asset, request.signal);
    if (clip && bbox) {
      const buffer = await clipCog(href, bbox, request.signal);
      const filename = attachmentFilename(item, href, "image/tiff").replace(/(\.[^.]+)?$/, "-area.tif");
      return new Response(buffer, {
        headers: {
          "Content-Type": "image/tiff",
          "Content-Disposition": contentDisposition(filename),
          "Cache-Control": "private, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const upstream = await openAllowedDownload(href, safeRangeHeader(request.headers.get("range")), request.signal);
    return downloadResponse(upstream, attachmentFilename(item, href, upstream.headers.get("content-type")));
  } catch (error) {
    const status = error instanceof DownloadError ? error.status : 502;
    const message = error instanceof AreaError || error instanceof DownloadError ? error.message : safeUpstreamError(error);
    return jsonError(message, status);
  }
}
