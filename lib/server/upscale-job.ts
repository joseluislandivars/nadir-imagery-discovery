import "server-only";

import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { geometryBBox } from "@/lib/geo";
import type { AreaGeometry } from "@/lib/types";
import {
  UPSCALE_MAX_EDGE,
  UPSCALE_OVERLAP,
  UPSCALE_SCALE,
  UPSCALE_TILE,
  blendUpscale,
  extractTile,
  scaledAffine,
  tileOrigins,
  type UpscaleModel,
} from "@/lib/upscale";
import { writeUpscaleGeotiff } from "@/lib/upscale-tiff";
import { readAligned } from "@/lib/server/cog-window";
import { upscaleInputs } from "@/lib/server/search";

const REAL_ESRGAN_URL =
  "https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/real_esrgan_x4plus/releases/v0.67.0/real_esrgan_x4plus-onnx-float.zip";
const REAL_ESRGAN_SHA256 = "2ac78e1073a67a7577116ac5c44af78f6cce9642efca3c8e62675d68255fa91c";

type OrtModule = typeof import("onnxruntime-node");
type OrtSession = Awaited<ReturnType<OrtModule["InferenceSession"]["create"]>>;

let ortModule: Promise<OrtModule> | null = null;

function loadOrt(): Promise<OrtModule> {
  ortModule ??= import("onnxruntime-node");
  return ortModule;
}

const sessions = new Map<string, Promise<OrtSession>>();
let gate: Promise<unknown> = Promise.resolve();

export async function runUpscale(
  source: string,
  item: string,
  geometry: AreaGeometry | null,
  model: UpscaleModel,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  return exclusive(async () => {
    if (signal?.aborted) return null;
    const inputs = await upscaleInputs(source, item, signal);
    if (!inputs) return null;
    const raster = await readAligned(
      inputs.files,
      geometry ? geometryBBox(geometry) : null,
      UPSCALE_MAX_EDGE,
      model.normalize,
      signal,
    );
    if (!raster || raster.channels !== model.bands.length) return null;
    const session = await sessionFor(model);
    const tiles = [];
    for (const y of tileOrigins(raster.height, UPSCALE_TILE, UPSCALE_OVERLAP)) {
      for (const x of tileOrigins(raster.width, UPSCALE_TILE, UPSCALE_OVERLAP)) {
        if (signal?.aborted) return null;
        const tile = extractTile(raster.planar, raster.width, raster.height, raster.channels, x, y, UPSCALE_TILE);
        const { Tensor } = await loadOrt();
        const output = await session.run({
          [session.inputNames[0] ?? "input"]: new Tensor("float32", tile, [1, raster.channels, UPSCALE_TILE, UPSCALE_TILE]),
        });
        const tensor = output[session.outputNames[0] ?? "output"];
        if (!tensor || tensor.dims[1] !== raster.channels) return null;
        tiles.push({ x, y, pixels: Float32Array.from(tensor.data as Float32Array) });
      }
    }
    const planar = blendUpscale(tiles, raster.width, raster.height, raster.channels, UPSCALE_OVERLAP, UPSCALE_SCALE);
    const geo = scaledAffine(raster, UPSCALE_SCALE);
    return writeUpscaleGeotiff({
      planar,
      width: raster.width * UPSCALE_SCALE,
      height: raster.height * UPSCALE_SCALE,
      channels: raster.channels,
      originX: geo.originX,
      originY: geo.originY,
      pixelX: geo.pixelX,
      pixelY: geo.pixelY,
      epsg: raster.epsg,
      model,
    });
  });
}

function sessionFor(model: UpscaleModel): Promise<OrtSession> {
  const existing = sessions.get(model.id);
  if (existing) return existing;
  const created = loadSession(model);
  sessions.set(model.id, created);
  created.catch(() => sessions.delete(model.id));
  return created;
}

async function loadSession(model: UpscaleModel): Promise<OrtSession> {
  const { InferenceSession } = await loadOrt();
  const file = model.id === "real-esrgan" ? await realEsrganPath() : bundled(model.id);
  return InferenceSession.create(file, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
    intraOpNumThreads: 2,
  });
}

function bundled(id: "sen2sr" | "satlas"): string {
  return path.join(process.cwd(), "models", id === "sen2sr" ? "sen2sr-lite-10band-x4.onnx" : "satlas-esrgan-1s2.onnx");
}

async function realEsrganPath(): Promise<string> {
  const dir = path.join(tmpdir(), "nadir-models", "real-esrgan-x4plus");
  const onnx = path.join(dir, "real_esrgan_x4plus.onnx");
  try {
    if ((await stat(onnx)).size > 1_000) return onnx;
  } catch {
    // The zip is fetched once and kept beside its weight file.
  }
  const response = await fetch(REAL_ESRGAN_URL, {
    headers: { "User-Agent": "Nadir/1.0" },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error("The upscale model could not be fetched.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 120_000_000) throw new Error("The upscale model could not be fetched.");
  if (createHash("sha256").update(bytes).digest("hex") !== REAL_ESRGAN_SHA256) {
    throw new Error("The upscale model could not be fetched.");
  }
  const zip = await JSZip.loadAsync(bytes);
  const model = zip.file(/real_esrgan_x4plus\.onnx$/)[0];
  const weights = zip.file(/real_esrgan_x4plus\.data$/)[0];
  if (!model || !weights) throw new Error("The upscale model could not be fetched.");
  await mkdir(dir, { recursive: true });
  await writeFile(onnx, await model.async("nodebuffer"));
  await writeFile(path.join(dir, "real_esrgan_x4plus.data"), await weights.async("nodebuffer"));
  return onnx;
}

function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = gate.then(job, job);
  gate = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
