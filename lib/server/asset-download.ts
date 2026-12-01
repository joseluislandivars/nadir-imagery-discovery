import "server-only";

import { DownloadError, attachmentFilename, downloadResponse, openAllowedDownload, safeRangeHeader } from "@/lib/download";
import { AreaError } from "@/lib/geo";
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
  try {
    const href = await resolveDownloadTarget(source, item, asset, request.signal);
    const upstream = await openAllowedDownload(href, safeRangeHeader(request.headers.get("range")), request.signal);
    return downloadResponse(upstream, attachmentFilename(item, href, upstream.headers.get("content-type")));
  } catch (error) {
    const status = error instanceof DownloadError ? error.status : 502;
    const message = error instanceof AreaError || error instanceof DownloadError ? error.message : safeUpstreamError(error);
    return jsonError(message, status);
  }
}
