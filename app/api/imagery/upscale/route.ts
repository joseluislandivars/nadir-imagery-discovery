import { validateAndCleanGeometry } from "@/lib/geo";
import { upscaleModelFor } from "@/lib/upscale";
import { contentDisposition } from "@/lib/download";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { runUpscale, UpscaleBusyError } from "@/lib/server/upscale-job";
import { isCatalogId, isSafeItemId } from "@/lib/urls";

export async function POST(request: Request) {
  if (!allow(`upscale:${clientKey(request)}`, 4, 60_000)) return new Response(null, { status: 429 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const record = body as { source?: unknown; item?: unknown; geometry?: unknown };
  const source = typeof record.source === "string" ? record.source : "";
  const item = typeof record.item === "string" ? record.item : "";
  const model = upscaleModelFor(source);
  if (!model || !isCatalogId(source) || !isSafeItemId(item)) return new Response(null, { status: 400 });
  try {
    const geometry = record.geometry == null ? null : validateAndCleanGeometry(record.geometry);
    const bytes = await runUpscale(source, item, geometry, model, request.signal);
    if (!bytes) return new Response(null, { status: 502 });
    const stem = item.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "scene";
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/tiff",
        "Content-Disposition": contentDisposition(`${stem}-x4.tif`),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof UpscaleBusyError) return jsonError("Too many download links. Wait a moment and try again.", 503);
    return new Response(null, { status: 502 });
  }
}
