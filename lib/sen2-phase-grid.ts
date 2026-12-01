import { SEN2_PHASE_GRID } from "@/lib/sen2-phase-grid-data";

type PhaseLevel = { readonly mean: number; readonly delta: readonly number[] };

/** Remove SEN2SR's stationary 4×4 pixel-shuffle lattice. Each 4×4 block keeps its mean. */
export function removePhaseGrid(
  planar: Float32Array,
  width: number,
  height: number,
  channels: number,
  table: readonly (readonly PhaseLevel[])[] = SEN2_PHASE_GRID,
): void {
  if (width < 4 || height < 4) return;
  const plane = width * height;
  const scratch = new Float64Array(16);
  for (let channel = 0; channel < channels; channel += 1) {
    const levels = table[channel];
    if (!levels || levels.length === 0) continue;
    const base = channel * plane;
    for (let y = 0; y + 4 <= height; y += 4) {
      for (let x = 0; x + 4 <= width; x += 4) {
        let mean = 0;
        let finite = true;
        for (let oy = 0; oy < 4 && finite; oy += 1) {
          for (let ox = 0; ox < 4; ox += 1) {
            const value = planar[base + (y + oy) * width + (x + ox)] ?? 0;
            if (!Number.isFinite(value)) {
              finite = false;
              break;
            }
            mean += value;
          }
        }
        if (!finite) continue;
        mean /= 16;
        deltasFor(levels, mean, scratch);
        for (let oy = 0; oy < 4; oy += 1) {
          for (let ox = 0; ox < 4; ox += 1) {
            const index = base + (y + oy) * width + (x + ox);
            planar[index] = (planar[index] ?? 0) - scratch[oy * 4 + ox]!;
          }
        }
      }
    }
  }
}

function deltasFor(levels: readonly PhaseLevel[], mean: number, into: Float64Array): void {
  const first = levels[0];
  const last = levels[levels.length - 1];
  if (!first || !last) return;
  if (mean <= first.mean) {
    copyDelta(first.delta, into);
    return;
  }
  if (mean >= last.mean) {
    copyDelta(last.delta, into);
    return;
  }
  let upper = 1;
  while (upper < levels.length - 1 && (levels[upper]?.mean ?? Infinity) < mean) upper += 1;
  const low = levels[upper - 1] ?? first;
  const high = levels[upper] ?? last;
  const span = high.mean - low.mean || 1;
  const weight = (mean - low.mean) / span;
  for (let index = 0; index < 16; index += 1) {
    const start = low.delta[index] ?? 0;
    into[index] = start + ((high.delta[index] ?? 0) - start) * weight;
  }
}

function copyDelta(delta: readonly number[], into: Float64Array): void {
  for (let index = 0; index < 16; index += 1) into[index] = delta[index] ?? 0;
}
