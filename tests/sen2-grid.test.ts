import { InferenceSession, Tensor } from "onnxruntime-node";
import { describe, expect, it } from "vitest";
import { removePhaseGrid } from "@/lib/sen2-phase-grid";
import { UPSCALE_OVERLAP, UPSCALE_PAD, UPSCALE_SCALE, UPSCALE_TILE, blendUpscale, clampReflectanceFloor, cropPlanar, extractTile, reflectPadPlanar, tileOrigins } from "@/lib/upscale";

describe("SEN2SR live window", () => {
  it("pads every inference by 16 source pixels and removes the 4-pixel lattice", async () => {
    expect(UPSCALE_PAD).toBeGreaterThanOrEqual(16);
    const session = await InferenceSession.create("models/sen2sr-lite-10band-x4.onnx", { executionProviders: ["cpu"] });
    const raw = await runWindow(session, false);
    const fixed = await runWindow(session, true);
    console.log("SEN2SR B4 phase-mod-4 raw", raw);
    console.log("SEN2SR B4 phase-mod-4 corrected", fixed);
    expect(Math.max(...raw.rows)).toBeGreaterThan(0.012);
    expect(Math.max(...fixed.rows)).toBeLessThan(Math.max(...raw.rows) / 2);
    expect(Math.max(...fixed.cols)).toBeLessThan(Math.max(...raw.cols) / 2);
    const rawSpread = Math.max(...raw.rows) / Math.min(...raw.rows);
    const fixedSpread = Math.max(...fixed.rows) / Math.min(...fixed.rows);
    expect(fixedSpread).toBeLessThan(rawSpread);
  }, 30_000);
});

async function runWindow(session: InferenceSession, correct: boolean) {
  const width = 96;
  const height = 96;
  const channels = 10;
  const source = new Float32Array(channels * width * height);
  for (let channel = 0; channel < channels; channel += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        source[(channel * height + y) * width + x] = 0.08 + (x / (width - 1)) * 0.35 + (y / (height - 1)) * 0.12 + channel * 0.01 + Math.sin(x / 6) * 0.04;
      }
    }
  }
  const paddedWidth = width + UPSCALE_PAD * 2;
  const paddedHeight = height + UPSCALE_PAD * 2;
  const padded = reflectPadPlanar(source, width, height, channels, UPSCALE_PAD);
  const tiles = [];
  for (const y of tileOrigins(paddedHeight, UPSCALE_TILE, UPSCALE_OVERLAP)) {
    for (const x of tileOrigins(paddedWidth, UPSCALE_TILE, UPSCALE_OVERLAP)) {
      const tile = extractTile(padded, paddedWidth, paddedHeight, channels, x, y, UPSCALE_TILE);
      const output = await session.run({ input: new Tensor("float32", tile, [1, channels, UPSCALE_TILE, UPSCALE_TILE]) });
      const tensor = output[session.outputNames[0] ?? "output"];
      const pixels = Float32Array.from(tensor?.data as ArrayLike<number>);
      const side = Math.round(Math.sqrt(pixels.length / channels));
      if (correct) removePhaseGrid(pixels, side, side, channels);
      tiles.push({ x, y, pixels });
    }
  }
  const blended = blendUpscale(tiles, paddedWidth, paddedHeight, channels, UPSCALE_OVERLAP, UPSCALE_SCALE);
  clampReflectanceFloor(blended);
  const cropped = cropPlanar(blended, paddedWidth * UPSCALE_SCALE, paddedHeight * UPSCALE_SCALE, channels, UPSCALE_PAD * UPSCALE_SCALE);
  return phaseDiffs(cropped.planar.subarray(0, cropped.width * cropped.height), cropped.width, cropped.height);
}

function phaseDiffs(plane: Float32Array, width: number, height: number) {
  const rows = [0, 0, 0, 0];
  const rowCount = [0, 0, 0, 0];
  const cols = [0, 0, 0, 0];
  const colCount = [0, 0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      cols[x % 4] = (cols[x % 4] ?? 0) + Math.abs((plane[y * width + x] ?? 0) - (plane[y * width + x + 1] ?? 0));
      colCount[x % 4] = (colCount[x % 4] ?? 0) + 1;
    }
  }
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rows[y % 4] = (rows[y % 4] ?? 0) + Math.abs((plane[y * width + x] ?? 0) - (plane[(y + 1) * width + x] ?? 0));
      rowCount[y % 4] = (rowCount[y % 4] ?? 0) + 1;
    }
  }
  return {
    rows: rows.map((value, index) => value / (rowCount[index] || 1)),
    cols: cols.map((value, index) => value / (colCount[index] || 1)),
  };
}
