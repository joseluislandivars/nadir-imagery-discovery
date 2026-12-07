import "server-only";

import { DownloadError, attachmentFilename, contentDisposition, downloadResponse, openAllowedDownload, probeContentLength, safeRangeHeader } from "@/lib/download";
import { CLIP_SOURCES, parseClipBBox } from "@/lib/downloads";
import { NDVI_ENABLED, supportsNdvi } from "@/lib/ndvi";
import { renderNdviDownload } from "@/lib/server/ndvi";
import { AreaError } from "@/lib/geo";
import { hlsExtrasFromParams, isHlsReflectanceAsset } from "@/lib/hls";
import { clipCog } from "@/lib/server/clip-cog";
import { clipLandsatArea, clipReflectance, clipSentinel1Area } from "@/lib/server/clip-area";
import { renderHls } from "@/lib/server/hls-scene";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { resolveDownloadTarget } from "@/lib/server/search";
import { isCatalogId, isSafeAssetName, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function handleAssetDownload(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  const asset = url.searchParams.get("asset") ?? "";
  const clip = url.searchParams.get("clip") === "1";
  if (asset === "ndvi" && !NDVI_ENABLED) return jsonError("That download is not available.", 502);
  if (!allow(`download:${clientKey(request)}`, 40, 60_000)) {
    return jsonError("Too many download links. Wait a moment and try again.", 429);
  }
  if (!isCatalogId(source) || !isSafeItemId(item) || !isSafeAssetName(asset)) {
    return jsonError("That download is not valid.", 400);
  }
  const bbox = parseClipBBox(url.searchParams.get("bbox"));
  if (clip && (!bbox || !CLIP_SOURCES.has(source))) return jsonError("That download is not valid.", 400);
  try {
    if (asset === "ndvi") {
      if (!NDVI_ENABLED || !supportsNdvi(source)) return jsonError("That download is not available.", 502);
      const bytes = await renderNdviDownload(source, item, clip ? bbox : null, request.signal);
      const filename = `${item.replace(/[^\w.-]+/g, "_")}-ndvi.tif`;
      return fileResponse(Buffer.from(bytes), filename, request.method);
    }
    if (source === "sentinel-1" && !clip) return jsonError("That download is not available.", 502);
    if (source === "hls") {
      const part = url.searchParams.get("part");
      const assetKey = asset.toLowerCase();
      const product = part === "fmask" || assetKey === "fmask" ? "fmask" : part === "thermal" ? "thermal" : clip || isHlsReflectanceAsset(asset) ? "stack" : null;
      if (product) {
        const rendered = await renderHls(item, clip ? bbox : null, hlsExtrasFromParams(url.searchParams), product, request.signal);
        return fileResponse(new Uint8Array(rendered.bytes), rendered.filename, request.method);
      }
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
      return fileResponse(new Uint8Array(buffer), filename, request.method);
    }
    if (request.method === "HEAD") {
      const length = await probeContentLength(href, request.signal);
      if (length == null) return jsonError("The provider did not return the file.", 502);
      return new Response(null, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": contentDisposition(attachmentFilename(item, href, null)),
          "Content-Length": String(length),
          // App routes drop Content-Length. The same size is repeated where clients can read it.
          "x-nadir-bytes": String(length),
          "Cache-Control": "private, no-store",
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

function fileResponse(bytes: Uint8Array, filename: string, method: string): Response {
  const headers = new Headers({
    "Content-Type": "image/tiff",
    "Content-Disposition": contentDisposition(filename),
    "Content-Length": String(bytes.byteLength),
    "x-nadir-bytes": String(bytes.byteLength),
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(Buffer.from(bytes), { status: 200, headers });
}
