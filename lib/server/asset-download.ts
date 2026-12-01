import "server-only";

import { DownloadError, attachmentFilename, contentDisposition, downloadResponse, openAllowedDownload, safeRangeHeader } from "@/lib/download";
import { CLIP_SOURCES, parseClipBBox } from "@/lib/downloads";
import { AreaError } from "@/lib/geo";
import { hlsExtrasFromParams, isHlsReflectanceAsset } from "@/lib/hls";
import { clipCog } from "@/lib/server/clip-cog";
import { clipLandsatArea, clipReflectance, clipSentinel1Area } from "@/lib/server/clip-area";
import { renderHls } from "@/lib/server/hls-scene";
import { renderSentinel1Scene } from "@/lib/server/sentinel1-scene";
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
    if (source === "hls") {
      const part = url.searchParams.get("part");
      const assetKey = asset.toLowerCase();
      const product = part === "fmask" || assetKey === "fmask" ? "fmask" : part === "thermal" ? "thermal" : clip || isHlsReflectanceAsset(asset) ? "stack" : null;
      if (product) {
        const rendered = await renderHls(item, clip ? bbox : null, hlsExtrasFromParams(url.searchParams), product, request.signal);
        return new Response(new Uint8Array(rendered.bytes), {
          headers: {
            "Content-Type": "image/tiff",
            "Content-Disposition": contentDisposition(rendered.filename),
            "Cache-Control": "private, max-age=300",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }
    if (source === "sentinel-1" && !clip) {
      const scene = await renderSentinel1Scene(item, request.signal);
      return new Response(scene.stream, {
        headers: {
          "Content-Type": "image/tiff",
          "Content-Disposition": contentDisposition(scene.filename),
          "Content-Length": String(scene.totalBytes),
          "Cache-Control": "private, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const href = await resolveDownloadTarget(source, item, asset, request.signal);
    if (clip && bbox) {
      const product = url.searchParams.get("product");
      const edges = url.searchParams.get("edges") === "1";
      const scl = url.searchParams.get("scl") === "1";
      const buffer =
        source === "sentinel-2" && product === "reflectance"
          ? await clipReflectance(item, bbox, edges, scl, request.signal)
          : source === "landsat"
              ? await clipLandsatArea(item, bbox, request.signal)
              : source === "sentinel-1"
                ? await clipSentinel1Area(item, bbox, request.signal)
                : await clipCog(href, bbox, request.signal);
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
