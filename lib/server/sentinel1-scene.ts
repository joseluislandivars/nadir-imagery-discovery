import "server-only";

import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fromUrl } from "geotiff";
import { isAllowedDownloadUrl } from "@/lib/download";
import { AreaError } from "@/lib/geo";
import { stackRtcImages } from "@/lib/sentinel1-stack";
import { signPlanetaryComputerMany } from "@/lib/server/runtime";
import { sceneFeature } from "@/lib/server/search";
import { isSafeItemId } from "@/lib/urls";

const CACHE_MS = 2 * 60 * 60 * 1000;
const cacheDir = join(tmpdir(), "nadir-s1-cache");

export type Sentinel1File = { path: string; bytes: number; filename: string };

type State = { status: "building" } | { status: "ready"; file: Sentinel1File } | { status: "error"; message: string };

const states = new Map<string, State>();

/** Return the finished COG, or null while a background build is in progress. */
export async function readySentinel1Scene(item: string): Promise<Sentinel1File | null> {
  if (!isSafeItemId(item)) throw new AreaError("That download is not available.");
  const current = states.get(item);
  if (current?.status === "ready") return current.file;
  if (current?.status === "error") {
    states.delete(item);
    throw new AreaError(current.message);
  }
  if (current?.status === "building") return null;
  states.set(item, { status: "building" });
  const cached = await cachedFile(item);
  if (cached) {
    states.set(item, { status: "ready", file: cached });
    return cached;
  }
  void buildToCache(item)
    .then((file) => states.set(item, { status: "ready", file }))
    .catch((error: unknown) => {
      const message = error instanceof AreaError ? error.message : "That download is not available.";
      states.set(item, { status: "error", message });
    });
  return null;
}

async function buildToCache(item: string): Promise<Sentinel1File> {
  const signal = AbortSignal.timeout(50 * 60_000);
  const feature = await sceneFeature("sentinel-1", item, signal);
  const vv = feature?.assets?.vv?.href;
  const vh = feature?.assets?.vh?.href;
  if (!vv || !vh) throw new AreaError("That download is not available.");
  const signed = await signPlanetaryComputerMany([vv, vh], signal);
  if (signed.some((href) => !isAllowedDownloadUrl(href))) throw new AreaError("That download is not available.");
  const open = async (href: string) => (await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false }, signal)).getImage();
  const stacked = await stackRtcImages(await open(signed[0] ?? ""), await open(signed[1] ?? ""), signal);
  await mkdir(cacheDir, { recursive: true });
  const stem = fileStem(item);
  const part = join(cacheDir, `${stem}.part`);
  const path = join(cacheDir, `${stem}.tif`);
  try {
    const reader = stacked.stream.getReader();
    const body = Readable.from((async function* () {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    })());
    await pipeline(body, createWriteStream(part));
    const info = await stat(part);
    if (info.size !== stacked.totalBytes) throw new AreaError("That download is not available.");
    await rename(part, path);
    return { path, bytes: info.size, filename: `${stem}-vv-vh.tif` };
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

async function cachedFile(item: string): Promise<Sentinel1File | null> {
  const stem = fileStem(item);
  const path = join(cacheDir, `${stem}.tif`);
  try {
    const info = await stat(path);
    if (info.size <= 0 || Date.now() - info.mtimeMs > CACHE_MS) return null;
    return { path, bytes: info.size, filename: `${stem}-vv-vh.tif` };
  } catch {
    return null;
  }
}

function fileStem(item: string): string {
  return item.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 100) || "scene";
}
