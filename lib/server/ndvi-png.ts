import "server-only";

import { PNG } from "pngjs";
import { ndvi, ndviRgb, reflectance, type ReflectanceScale } from "@/lib/analysis";

export function renderNdviPng(reds: ArrayLike<number>, nirs: ArrayLike<number>, width: number, height: number, scale: ReflectanceScale): Buffer {
  const png = new PNG({ width, height });
  const count = width * height;
  for (let index = 0; index < count; index += 1) {
    const red = reflectance(reds[index] ?? Number.NaN, scale);
    const nir = reflectance(nirs[index] ?? Number.NaN, scale);
    const value = red != null && nir != null ? ndvi(red, nir) : null;
    const offset = index * 4;
    if (value == null) {
      png.data[offset + 3] = 0;
      continue;
    }
    const [r, g, b] = ndviRgb(value);
    png.data[offset] = r;
    png.data[offset + 1] = g;
    png.data[offset + 2] = b;
    png.data[offset + 3] = 220;
  }
  return PNG.sync.write(png);
}
