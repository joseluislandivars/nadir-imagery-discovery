import "server-only";

import { open } from "node:fs/promises";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromUrl } from "geotiff";
import { isAllowedDownloadUrl } from "@/lib/download";
import { AreaError } from "@/lib/geo";
import { compressRtcStrip, planRtc, rtcFrame } from "@/lib/sentinel1-stack";
import { signPlanetaryComputerMany } from "@/lib/server/runtime";
import { sceneFeature } from "@/lib/server/search";
import { isSafeItemId } from "@/lib/urls";

const STALE_MS = 90_000;
const STRIP = 16;
const rootDir = join(tmpdir(), "nadir-s1-scenes");

export type Sentinel1File = { path: string; bytes: number; filename: string };

export type Sentinel1Offer =
  | { status: "building" }
  | { status: "ready"; file: Sentinel1File }
  | { status: "error"; message: string };

type Meta = {
  status: "building" | "ready" | "error";
  updatedAt: number;
  tilesDone: number;
  tilesTotal: number;
  cursor: number;
  headerLength: number;
  bytes: number;
  filename: string;
  message: string;
};

const workers = new Map<string, Promise<void>>();

/** Shared by HEAD and GET. Building stays 202 for both; a failed build is an error for both. */
export async function offerSentinel1Scene(item: string): Promise<Sentinel1Offer> {
  if (!isSafeItemId(item)) return { status: "error", message: "That download is not available." };
  const dir = sceneDir(item);
  await mkdir(dir, { recursive: true });
  const existing = await readMeta(dir);
  if (existing?.status === "ready") {
    const file = await readyFile(dir, existing);
    if (file) return { status: "ready", file };
  }
  if (workers.has(item) || (existing?.status === "building" && Date.now() - existing.updatedAt < STALE_MS)) {
    return { status: "building" };
  }
  if (existing?.status === "error" && Date.now() - existing.updatedAt < STALE_MS) {
    return { status: "error", message: existing.message || "That download is not available." };
  }
  let finish = () => undefined as void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  workers.set(item, pending);
  void runBuild(item, dir)
    .catch((error: unknown) => {
      console.error("[sentinel-1] full-scene build failed", item, error);
    })
    .finally(() => {
      finish();
    });
  const job = pending;
  void job.finally(() => {
    if (workers.get(item) === job) workers.delete(item);
  });
  return { status: "building" };
}

async function runBuild(item: string, dir: string): Promise<void> {
  const filename = `${fileStem(item)}-vv-vh.tif`;
  let closed = false;
  let chain = Promise.resolve();
  const enqueue = (meta: Meta) => {
    chain = chain
      .catch(() => undefined)
      .then(() => (closed && meta.status === "building" ? undefined : writeMeta(dir, meta)));
    return chain;
  };
  try {
    const previous = await readMeta(dir);
    const resume = previous?.status === "building" || previous?.status === "error" ? previous : null;
    await enqueue({
      status: "building",
      updatedAt: Date.now(),
      tilesDone: resume?.tilesDone ?? 0,
      tilesTotal: resume?.tilesTotal ?? 0,
      cursor: resume?.cursor ?? 0,
      headerLength: resume?.headerLength ?? 0,
      bytes: 0,
      filename,
      message: "",
    });
    const signal = AbortSignal.timeout(80 * 60_000);
    const feature = await sceneFeature("sentinel-1", item, signal);
    const vvHref = feature?.assets?.vv?.href;
    const vhHref = feature?.assets?.vh?.href;
    if (!vvHref || !vhHref) throw new AreaError("That download is not available.");
    const signed = await signPlanetaryComputerMany([vvHref, vhHref], signal);
    if (signed.some((href) => !isAllowedDownloadUrl(href))) throw new AreaError("That download is not available.");
    const openImage = async (href: string) =>
      (await fromUrl(href, { headers: { "User-Agent": "Nadir/1.0" }, allowFullFile: false, cacheSize: 32 } as never, signal)).getImage();
    const vv = await openImage(signed[0] ?? "");
    const vh = await openImage(signed[1] ?? "");
    const frame = await rtcFrame(vv, vh);
    const total = frame.tilesX * frame.tilesY;
    const counts = await loadCounts(dir, total, resume, frame.headerLength);
    let tilesDone = counts.tilesDone;
    let persisted = tilesDone;
    let cursor = frame.headerLength + sumCounts(counts.values, tilesDone);
    const tifPath = join(dir, "scene.tif");
    const handle = await open(tifPath, "r+").catch(() => open(tifPath, "w+"));
    const beat = setInterval(() => {
      if (closed) return;
      void enqueue({
        status: "building",
        updatedAt: Date.now(),
        tilesDone: persisted,
        tilesTotal: total,
        cursor,
        headerLength: frame.headerLength,
        bytes: 0,
        filename,
        message: "",
      });
    }, 20_000);
    try {
      if (tilesDone === 0) await handle.truncate(frame.headerLength);
      const started = Date.now();
      while (tilesDone < total) {
        if (signal.aborted) throw new AreaError("That download is not available.");
        const tileX = tilesDone % frame.tilesX;
        const tileY = Math.floor(tilesDone / frame.tilesX);
        const count = Math.min(STRIP, frame.tilesX - tileX, total - tilesDone);
        const tiles = await compressRtcStrip(vv, vh, frame, tileX, tileY, count);
        for (const tile of tiles) {
          await handle.write(tile, 0, tile.length, cursor);
          counts.values[tilesDone] = tile.length;
          cursor += tile.length;
          tilesDone += 1;
        }
        await writeCounts(dir, counts.values);
        persisted = tilesDone;
        await enqueue({
          status: "building",
          updatedAt: Date.now(),
          tilesDone,
          tilesTotal: total,
          cursor,
          headerLength: frame.headerLength,
          bytes: 0,
          filename,
          message: "",
        });
        if (tilesDone <= STRIP * 4 || tilesDone % (STRIP * 8) === 0) {
          const seconds = Math.max(1, (Date.now() - started) / 1000);
          console.log(`[sentinel-1] ${item} ${tilesDone}/${total} tiles, ${Math.round(cursor / 1_048_576)} MiB, ${Math.round(tilesDone / seconds)} tiles/s`);
        }
      }
      const plan = planRtc(frame, counts.values);
      if (plan.header.byteLength !== frame.headerLength) throw new AreaError("That download is not available.");
      await handle.write(plan.header, 0, plan.header.byteLength, 0);
      await handle.truncate(plan.totalBytes);
    } finally {
      closed = true;
      clearInterval(beat);
      await handle.close();
    }
    await chain;
    const info = await stat(tifPath);
    const plan = planRtc(frame, counts.values);
    if (info.size !== plan.totalBytes) throw new AreaError("That download is not available.");
    await enqueue({
      status: "ready",
      updatedAt: Date.now(),
      tilesDone: total,
      tilesTotal: total,
      cursor: info.size,
      headerLength: frame.headerLength,
      bytes: info.size,
      filename,
      message: "",
    });
    console.log(`[sentinel-1] ${item} ready, ${info.size} bytes`);
  } catch (error) {
    closed = true;
    console.error("[sentinel-1] full-scene build failed", item, error);
    await chain;
    const previous = await readMeta(dir);
    await enqueue({
      status: "error",
      updatedAt: Date.now(),
      tilesDone: previous?.tilesDone ?? 0,
      tilesTotal: previous?.tilesTotal ?? 0,
      cursor: previous?.cursor ?? 0,
      headerLength: previous?.headerLength ?? 0,
      bytes: 0,
      filename,
      message: "That download is not available.",
    });
  }
}

async function readyFile(dir: string, meta: Meta): Promise<Sentinel1File | null> {
  const path = join(dir, "scene.tif");
  try {
    const info = await stat(path);
    if (info.size <= 0 || info.size !== meta.bytes) return null;
    return { path, bytes: info.size, filename: meta.filename };
  } catch {
    return null;
  }
}

async function loadCounts(dir: string, total: number, resume: Meta | null, headerLength: number): Promise<{ values: Uint32Array; tilesDone: number }> {
  const values = new Uint32Array(total);
  if (!resume || resume.tilesTotal !== total || resume.headerLength !== headerLength || resume.tilesDone <= 0) {
    return { values, tilesDone: 0 };
  }
  try {
    const storedRaw = await readFile(join(dir, "counts.bin"));
    const copy = new ArrayBuffer(storedRaw.byteLength);
    new Uint8Array(copy).set(storedRaw);
    const stored = new Uint32Array(copy);
    if (stored.length !== total) return { values, tilesDone: 0 };
    values.set(stored);
    return { values, tilesDone: Math.min(resume.tilesDone, total) };
  } catch {
    return { values, tilesDone: 0 };
  }
}

function sumCounts(counts: Uint32Array, tiles: number): number {
  let total = 0;
  for (let index = 0; index < tiles; index += 1) total += counts[index] ?? 0;
  return total;
}

async function writeCounts(dir: string, counts: Uint32Array): Promise<void> {
  const copy = new Uint8Array(counts.byteLength);
  copy.set(new Uint8Array(counts.buffer, counts.byteOffset, counts.byteLength));
  await writeFile(join(dir, "counts.bin"), copy);
}

async function readMeta(dir: string): Promise<Meta | null> {
  try {
    const parsed = JSON.parse(await readFile(join(dir, "meta.json"), "utf8")) as Partial<Meta>;
    if (parsed.status !== "building" && parsed.status !== "ready" && parsed.status !== "error") return null;
    return {
      status: parsed.status,
      updatedAt: Number(parsed.updatedAt) || 0,
      tilesDone: Number(parsed.tilesDone) || 0,
      tilesTotal: Number(parsed.tilesTotal) || 0,
      cursor: Number(parsed.cursor) || 0,
      headerLength: Number(parsed.headerLength) || 0,
      bytes: Number(parsed.bytes) || 0,
      filename: typeof parsed.filename === "string" ? parsed.filename : "scene.tif",
      message: typeof parsed.message === "string" ? parsed.message : "",
    };
  } catch {
    return null;
  }
}

async function writeMeta(dir: string, meta: Meta): Promise<void> {
  const part = join(dir, "meta.json.part");
  await writeFile(part, JSON.stringify(meta));
  await rename(part, join(dir, "meta.json"));
}

function sceneDir(item: string): string {
  return join(rootDir, fileStem(item));
}

function fileStem(item: string): string {
  return item.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "scene";
}
