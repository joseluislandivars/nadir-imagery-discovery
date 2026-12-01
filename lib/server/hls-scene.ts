import "server-only";

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AreaError } from "@/lib/geo";
import { hlsColor, hlsFilename, hlsKind, hlsStackBands, HLS_THERMAL, matchAsset, type HlsExtras } from "@/lib/hls";
import { stackLocalBands, type LocalBand } from "@/lib/hls-gdal";
import { signPlanetaryComputer, signPlanetaryComputerMany } from "@/lib/server/runtime";
import { sceneFeature } from "@/lib/server/search";
import type { BBox } from "@/lib/types";

const REFLECTANCE = { scale: 0.0001, offset: 0, nodata: -9999, kind: "int16" as const };
const THERMAL = { scale: 0.01, offset: 0, nodata: -9999, kind: "int16" as const };
const FMASK = { scale: 1, offset: 0, nodata: 255, kind: "uint8" as const };

export async function renderHls(
  item: string,
  bbox: BBox | null,
  extras: HlsExtras,
  part: "stack" | "fmask" | "thermal",
  signal?: AbortSignal,
): Promise<{ bytes: Buffer; filename: string }> {
  const kind = hlsKind(item);
  const names = part === "fmask" ? ["Fmask"] : part === "thermal" ? (kind === "L30" ? [...HLS_THERMAL] : []) : hlsStackBands(kind, extras);
  if (names.length === 0) throw new AreaError("That download is not available.");
  const feature = await sceneFeature("hls", item, signal);
  const unsigned = names.map((name) => {
    const href = matchAsset(feature?.assets, name)?.href;
    if (!href) throw new AreaError("That download is not available.");
    return href;
  });
  const signed = await signPlanetaryComputerMany(unsigned, signal);
  const directory = await mkdtemp(path.join(tmpdir(), "nadir-hls-"));
  try {
    const local = await Promise.all(signed.map((href, index) => fetchBand(href, unsigned[index] ?? href, directory, index, signal)));
    const spec = part === "fmask" ? FMASK : part === "thermal" ? THERMAL : REFLECTANCE;
    const bands: LocalBand[] = names.map((name, index) => ({
      path: local[index]!,
      description: name,
      ...spec,
      color: part === "stack" ? hlsColor(name) : "Undefined",
    }));
    const bytes = stackLocalBands(bands, bbox, bbox ? 4096 : 8192);
    const filename = hlsFilename(item, names, bbox != null);
    return { bytes, filename };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function fetchBand(href: string, unsigned: string, directory: string, index: number, signal?: AbortSignal): Promise<string> {
  const file = path.join(directory, `${index}.tif`);
  let current = href;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(current, { signal, headers: { "User-Agent": "Nadir/1.0" }, redirect: "follow" });
    if (response.status === 403 && attempt === 0) {
      await response.arrayBuffer().catch(() => undefined);
      current = await signPlanetaryComputer(unsigned, signal);
      continue;
    }
    if (response.status === 429 || response.status === 503) {
      await response.arrayBuffer().catch(() => undefined);
      await delay(500 * 2 ** attempt, signal);
      continue;
    }
    if (!response.ok) throw new AreaError("That download is not available.");
    await writeFile(file, Buffer.from(await response.arrayBuffer()));
    return file;
  }
  throw new AreaError("That download is not available.");
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new AreaError("That download is not available."));
      },
      { once: true },
    );
  });
}
