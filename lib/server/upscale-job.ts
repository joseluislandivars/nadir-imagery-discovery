import "server-only";

import path from "node:path";
import { geometryBBox } from "@/lib/geo";
import type { AreaGeometry } from "@/lib/types";
import {
  UPSCALE_MAX_EDGE,
  UPSCALE_OVERLAP,
  UPSCALE_SCALE,
  UPSCALE_TILE,
  blendUpscale,
  clampReflectanceFloor,
  extractTile,
  scaledAffine,
  tileOrigins,
  type UpscaleModel,
} from "@/lib/upscale";
import { writeUpscaleGeotiff } from "@/lib/upscale-tiff";
import { readAligned } from "@/lib/server/cog-window";
import { upscaleInputs } from "@/lib/server/search";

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
    clampReflectanceFloor(planar);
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
      source,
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
  return InferenceSession.create(bundled(model.id), {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
    intraOpNumThreads: 2,
  });
}

function bundled(id: "sen2sr" | "satlas"): string {
  return path.join(process.cwd(), "models", id === "sen2sr" ? "sen2sr-lite-10band-x4.onnx" : "satlas-esrgan-1s2.onnx");
}

function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = gate.then(job, job);
  gate = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
