/** The same stretch Planetary Computer uses for the HLS and Landsat preview. */
export const DISPLAY_FORMULA = "gamma RGB 2.7, saturation 1.5, sigmoidal RGB 15 0.55";
export const VISUAL_NOTE = "Visual only, not reflectance";

const XN = 0.95047;
const ZN = 1.08883;
const DELTA = 6 / 29;
const T0 = DELTA ** 3;
const ALPHA = 1 / (3 * DELTA * DELTA);
const BINTERCEPT = 4 / 29;

/** Make each output band as bright as the source reflectance, then apply the map stretch. */
export function visualRgb(output: Float32Array, width: number, height: number, source: Float32Array, sourceWidth: number, sourceHeight: number): Uint8Array {
  const matched = new Float32Array(output);
  matchBandMeans(matched, width * height, source, sourceWidth * sourceHeight, 3);
  const bytes = new Uint8Array(width * height * 3);
  const plane = width * height;
  for (let pixel = 0; pixel < plane; pixel += 1) {
    let red = clamp01(matched[pixel] ?? 0);
    let green = clamp01(matched[plane + pixel] ?? 0);
    let blue = clamp01(matched[plane * 2 + pixel] ?? 0);
    red = red ** (1 / 2.7);
    green = green ** (1 / 2.7);
    blue = blue ** (1 / 2.7);
    [red, green, blue] = saturate(red, green, blue, 1.5);
    red = sigmoidal(red, 15, 0.55);
    green = sigmoidal(green, 15, 0.55);
    blue = sigmoidal(blue, 15, 0.55);
    const offset = pixel * 3;
    bytes[offset] = byte(red);
    bytes[offset + 1] = byte(green);
    bytes[offset + 2] = byte(blue);
  }
  return bytes;
}

export function matchBandMeans(output: Float32Array, outPixels: number, source: Float32Array, sourcePixels: number, channels: number): void {
  for (let channel = 0; channel < channels; channel += 1) {
    const sourceMean = mean(source, channel * sourcePixels, sourcePixels);
    const outputMean = mean(output, channel * outPixels, outPixels);
    if (sourceMean <= 0 || outputMean <= 0) continue;
    const gain = sourceMean / outputMean;
    const start = channel * outPixels;
    for (let index = 0; index < outPixels; index += 1) output[start + index] = (output[start + index] ?? 0) * gain;
  }
}

function mean(samples: Float32Array, start: number, count: number): number {
  let sum = 0;
  let used = 0;
  for (let index = 0; index < count; index += 1) {
    const value = samples[start + index] ?? 0;
    if (value > 0) {
      sum += value;
      used += 1;
    }
  }
  return used ? sum / used : 0;
}

function saturate(red: number, green: number, blue: number, proportion: number): [number, number, number] {
  const lch = rgbToLch(red, green, blue);
  lch[1] *= proportion;
  return lchToRgb(lch[0], lch[1], lch[2]);
}

function sigmoidal(value: number, contrast: number, bias: number): number {
  const numerator = 1 / (1 + Math.exp(contrast * (bias - value))) - 1 / (1 + Math.exp(contrast * bias));
  const denominator = 1 / (1 + Math.exp(contrast * (bias - 1))) - 1 / (1 + Math.exp(contrast * bias));
  if (!Number.isFinite(denominator) || denominator === 0) return clamp01(value);
  return clamp01(numerator / denominator);
}

function rgbToLch(red: number, green: number, blue: number): [number, number, number] {
  const linear = [red, green, blue].map(srgbToLinear) as [number, number, number];
  const x = (linear[0] * 0.4124564 + linear[1] * 0.3575761 + linear[2] * 0.1804375) / XN;
  const y = linear[0] * 0.2126729 + linear[1] * 0.7151522 + linear[2] * 0.072175;
  const z = (linear[0] * 0.0193339 + linear[1] * 0.119192 + linear[2] * 0.9503041) / ZN;
  const fx = labPivot(x);
  const fy = labPivot(y);
  const fz = labPivot(z);
  const l = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  return [l, Math.hypot(a, b), Math.atan2(b, a)];
}

function lchToRgb(l: number, c: number, h: number): [number, number, number] {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = labUndo(fx) * XN;
  const y = labUndo(fy);
  const z = labUndo(fz) * ZN;
  const red = linearToSrgb(x * 3.2404542 + y * -1.5371385 + z * -0.4985314);
  const green = linearToSrgb(x * -0.969266 + y * 1.8760108 + z * 0.041556);
  const blue = linearToSrgb(x * 0.0556434 + y * -0.2040259 + z * 1.0572252);
  return [clamp01(red), clamp01(green), clamp01(blue)];
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

function labPivot(value: number): number {
  return value > T0 ? value ** (1 / 3) : ALPHA * value + BINTERCEPT;
}

function labUndo(value: number): number {
  return value > DELTA ? value ** 3 : 3 * DELTA * DELTA * (value - BINTERCEPT);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function byte(value: number): number {
  return Math.round(clamp01(value) * 255);
}
