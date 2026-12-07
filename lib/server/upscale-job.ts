import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { geometryBBox } from "@/lib/geo";
import type { AreaGeometry } from "@/lib/types";
import {
  SEN2_OUTPUT_INDEX,
  UPSCALE_MAX_EDGE,
  UPSCALE_OVERLAP,
  UPSCALE_PAD,
  UPSCALE_SCALE,
  UPSCALE_MAX_RUNNING,
  UPSCALE_TILE,
  upscaleQueueAccepts,
  addBoaOffset,
  blendUpscale,
  clampReflectanceFloor,
  cropPlanar,
  extractTile,
  reflectPadPlanar,
  reorderPlanar,
  scaledAffine,
  tileOrigins,
  type UpscaleModel,
} from "@/lib/upscale";
import { removePhaseGrid } from "@/lib/sen2-phase-grid";
import { writeUpscaleGeotiff } from "@/lib/upscale-tiff";
import { visualRgb } from "@/lib/visual";
import { boaOffset } from "@/lib/clip-plan";
import { readAligned } from "@/lib/server/cog-window";
import { itemProperties, upscaleInputs } from "@/lib/server/search";
import { UPSCALE_BLOCKED_BYTES, UPSCALE_MODEL_FILES } from "@/lib/upscale-models";

type OrtModule = typeof import("onnxruntime-node");
type OrtSession = Awaited<ReturnType<OrtModule["InferenceSession"]["create"]>>;

let ortModule: Promise<OrtModule> | null = null;

function loadOrt(): Promise<OrtModule> {
  ortModule ??= import("onnxruntime-node");
  return ortModule;
}

const sessions = new Map<string, Promise<OrtSession>>();
let running = 0;
const waiting: Array<() => void> = [];

export class UpscaleBusyError extends Error {
  constructor() {
    super("busy");
    this.name = "UpscaleBusyError";
  }
}

export async function runUpscale(
  source: string,
  item: string,
  geometry: AreaGeometry | null,
  model: UpscaleModel,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  await acquireUpscale();
  try {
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
    const boaAddOffset = model.id === "sen2sr" ? boaOffset((await itemProperties(source, item, signal))["s2:processing_baseline"]) : 0;
    addBoaOffset(raster.planar, boaAddOffset);
    const paddedWidth = raster.width + UPSCALE_PAD * 2;
    const paddedHeight = raster.height + UPSCALE_PAD * 2;
    const padded = reflectPadPlanar(raster.planar, raster.width, raster.height, raster.channels, UPSCALE_PAD);
    const session = await sessionFor(model);
    const tiles = [];
    for (const y of tileOrigins(paddedHeight, UPSCALE_TILE, UPSCALE_OVERLAP)) {
      for (const x of tileOrigins(paddedWidth, UPSCALE_TILE, UPSCALE_OVERLAP)) {
        if (signal?.aborted) return null;
        const tile = extractTile(padded, paddedWidth, paddedHeight, raster.channels, x, y, UPSCALE_TILE);
        const { Tensor } = await loadOrt();
        const output = await session.run({
          [session.inputNames[0] ?? "input"]: new Tensor("float32", tile, [1, raster.channels, UPSCALE_TILE, UPSCALE_TILE]),
        });
        const tensor = output[session.outputNames[0] ?? "output"];
        if (!tensor || tensor.dims[1] !== raster.channels) return null;
        const pixels = Float32Array.from(tensor.data as ArrayLike<number>);
        const side = Math.round(Math.sqrt(pixels.length / raster.channels));
        if (model.id === "sen2sr" && side * side * raster.channels === pixels.length) removePhaseGrid(pixels, side, side, raster.channels);
        tiles.push({ x, y, pixels });
      }
    }
    const blended = blendUpscale(tiles, paddedWidth, paddedHeight, raster.channels, UPSCALE_OVERLAP, UPSCALE_SCALE);
    clampReflectanceFloor(blended);
    const cropped = cropPlanar(blended, paddedWidth * UPSCALE_SCALE, paddedHeight * UPSCALE_SCALE, raster.channels, UPSCALE_PAD * UPSCALE_SCALE);
    const planar = model.id === "sen2sr" ? reorderPlanar(cropped.planar, cropped.width, cropped.height, SEN2_OUTPUT_INDEX) : cropped.planar;
    const geo = scaledAffine(raster, UPSCALE_SCALE);
    const visual = model.id === "satlas" ? visualRgb(planar, cropped.width, cropped.height, raster.planar, raster.width, raster.height) : undefined;
    return writeUpscaleGeotiff({
      planar,
      ...(visual ? { visual } : {}),
      width: cropped.width,
      height: cropped.height,
      channels: planar.length / (cropped.width * cropped.height),
      originX: geo.originX,
      originY: geo.originY,
      pixelX: geo.pixelX,
      pixelY: geo.pixelY,
      epsg: raster.epsg,
      model,
      source,
      boaAddOffset,
    });
  } finally {
    releaseUpscale();
  }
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
  const file = await verifiedUpscaleOnnx(model.id);
  const { InferenceSession } = await loadOrt();
  return InferenceSession.create(file, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
    intraOpNumThreads: 2,
  });
}

async function verifiedUpscaleOnnx(id: "sen2sr" | "satlas"): Promise<string> {
  const files = UPSCALE_MODEL_FILES.filter((file) => file.model === id);
  let onnx = "";
  for (const file of files) {
    const full = path.join(process.cwd(), "models", file.name);
    const bytes = await readFile(full);
    if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error("upscale model hash");
    if (!file.name.endsWith(".onnx")) continue;
    if (bytes[0] === 0x80) throw new Error("upscale model hash");
    for (const token of UPSCALE_BLOCKED_BYTES) {
      if (bytes.includes(token)) throw new Error("upscale model hash");
    }
    onnx = full;
  }
  if (!onnx) throw new Error("upscale model hash");
  return onnx;
}

function acquireUpscale(): Promise<void> {
  if (running < UPSCALE_MAX_RUNNING) {
    running += 1;
    return Promise.resolve();
  }
  if (!upscaleQueueAccepts(running, waiting.length)) return Promise.reject(new UpscaleBusyError());
  return new Promise((resolve) => {
    waiting.push(() => {
      running += 1;
      resolve();
    });
  });
}

function releaseUpscale() {
  running = Math.max(0, running - 1);
  waiting.shift()?.();
}
