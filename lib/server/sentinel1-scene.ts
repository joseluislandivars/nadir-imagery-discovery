import "server-only";

import { fromUrl } from "geotiff";
import { isAllowedDownloadUrl } from "@/lib/download";
import { AreaError } from "@/lib/geo";
import { stackRtcImages } from "@/lib/sentinel1-stack";
import { signPlanetaryComputerMany } from "@/lib/server/runtime";
import { sceneFeature } from "@/lib/server/search";
import { isSafeItemId } from "@/lib/urls";

export async function renderSentinel1Scene(item: string, signal?: AbortSignal): Promise<{ stream: ReadableStream<Uint8Array>; totalBytes: number; filename: string }> {
  if (!isSafeItemId(item)) throw new AreaError("That download is not available.");
  const feature = await sceneFeature("sentinel-1", item, signal);
  const vv = feature?.assets?.vv?.href;
  const vh = feature?.assets?.vh?.href;
  if (!vv || !vh) throw new AreaError("That download is not available.");
  const signed = await signPlanetaryComputerMany([vv, vh], signal);
  if (signed.some((href) => !isAllowedDownloadUrl(href))) throw new AreaError("That download is not available.");
  const timeout = AbortSignal.timeout(12 * 60_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const open = async (href: string) => (await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, combined)).getImage();
  const stacked = await stackRtcImages(await open(signed[0] ?? ""), await open(signed[1] ?? ""), combined);
  const stem = item.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 100) || "scene";
  return { ...stacked, filename: `${stem}-vv-vh.tif` };
}
