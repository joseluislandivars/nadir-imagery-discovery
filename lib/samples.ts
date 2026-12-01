import type { SampleKind } from "@/lib/geotiff-write";

/** Decode a raster window using the file's SampleFormat and BitsPerSample. */
export function typedSamples(values: ArrayLike<number>, format: number, bits: number, kind: SampleKind): ArrayLike<number> {
  if (kind === "int16") return toInt16(values, format, bits);
  if (kind === "uint8") return toUint8(values);
  if (kind === "uint16") return toUint16(values);
  const out = new Float32Array(values.length);
  for (let index = 0; index < values.length; index += 1) out[index] = Number(values[index] ?? 0);
  return out;
}

/**
 * Signed 16-bit samples. A reader that ignored SampleFormat returns 0..65535;
 * values above 32767 are the two's-complement form of a negative sample.
 */
export function toInt16(values: ArrayLike<number>, format: number, bits: number): Int16Array {
  if (values instanceof Int16Array && format === 2) return values;
  const out = new Int16Array(values.length);
  const unsignedBits = bits === 16 && format !== 2;
  for (let index = 0; index < values.length; index += 1) {
    let value = Number(values[index] ?? 0);
    if (!Number.isFinite(value)) value = 0;
    if ((unsignedBits || value > 32767) && value >= 32768 && value <= 65535) value -= 65536;
    out[index] = value;
  }
  return out;
}

function toUint8(values: ArrayLike<number>): Uint8Array {
  if (values instanceof Uint8Array) return values;
  const out = new Uint8Array(values.length);
  for (let index = 0; index < values.length; index += 1) out[index] = Number(values[index] ?? 0);
  return out;
}

function toUint16(values: ArrayLike<number>): Uint16Array {
  if (values instanceof Uint16Array) return values;
  const out = new Uint16Array(values.length);
  for (let index = 0; index < values.length; index += 1) out[index] = Number(values[index] ?? 0);
  return out;
}
