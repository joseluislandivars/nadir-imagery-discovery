import "server-only";

import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { DownloadError, attachmentFilename, contentDisposition, downloadResponse, openAllowedDownload, safeRangeHeader } from "@/lib/download";
import { CLIP_SOURCES, parseClipBBox } from "@/lib/downloads";
import { supportsNdvi } from "@/lib/ndvi";
import { renderNdviDownload } from "@/lib/server/ndvi";
import { AreaError } from "@/lib/geo";
import { hlsExtrasFromParams, isHlsReflectanceAsset } from "@/lib/hls";
import { clipCog } from "@/lib/server/clip-cog";
import { clipLandsatArea, clipReflectance, clipSentinel1Area } from "@/lib/server/clip-area";
import { renderHls } from "@/lib/server/hls-scene";
import { offerSentinel1Scene } from "@/lib/server/sentinel1-scene";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { resolveDownloadTarget } from "@/lib/server/search";
import { isCatalogId, isSafeAssetName, isSafeItemId, safeUpstreamError } from "@/lib/urls";

export async function handleAssetDownload(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? "";
  const item = url.searchParams.get("item") ?? "";
  const asset = url.searchParams.get("asset") ?? "";
  const clip = url.searchParams.get("clip") === "1";
  const statusPoll = request.method === "HEAD" && source === "sentinel-1" && !clip;
  if (!allow(statusPoll ? `s1-status:${clientKey(request)}` : `download:${clientKey(request)}`, statusPoll ? 120 : 40, 60_000)) {
    return jsonError("Too many download links. Wait a moment and try again.", 429);
  }
  if (!isCatalogId(source) || !isSafeItemId(item) || !isSafeAssetName(asset)) {
    return jsonError("That download is not valid.", 400);
  }
  const bbox = parseClipBBox(url.searchParams.get("bbox"));
  if (clip && (!bbox || !CLIP_SOURCES.has(source))) return jsonError("That download is not valid.", 400);
  try {
    if (asset === "ndvi") {
      if (!supportsNdvi(source)) return jsonError("That download is not available.", 502);
      const bytes = await renderNdviDownload(source, item, clip ? bbox : null, request.signal);
      const filename = `${item.replace(/[^\w.-]+/g, "_")}-ndvi.tif`;
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": "image/tiff",
          "Content-Disposition": contentDisposition(filename),
          "Cache-Control": "private, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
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
      const offer = await offerSentinel1Scene(item);
      if (offer.status === "building") {
        return new Response(null, { status: 202, headers: { "Retry-After": "2", "Cache-Control": "no-store" } });
      }
      if (offer.status === "error") return jsonError(offer.message, 502);
      const headers = {
        "Content-Type": "image/tiff",
        "Content-Disposition": contentDisposition(offer.file.filename),
        "Content-Length": String(offer.file.bytes),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      };
      if (request.method === "HEAD") return new Response(null, { status: 200, headers });
      return new Response(Readable.toWeb(createReadStream(offer.file.path)) as ReadableStream<Uint8Array>, { headers });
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
