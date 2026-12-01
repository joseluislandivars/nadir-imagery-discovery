import { registerTag } from "geotiff";

export type SampleKind = "uint8" | "uint16" | "int16" | "float32";
export type ColorName = "Red" | "Green" | "Blue" | "Gray" | "Undefined";

export type BandSpec = {
  description: string;
  color: ColorName;
  scale?: number;
  offset?: number;
  units?: string;
};

export type GeoTiffOptions = {
  samples: ArrayLike<number>;
  width: number;
  height: number;
  channels: number;
  kind: SampleKind;
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
  epsg: number;
  description?: string;
  citation?: string;
  nodata?: number | "nan";
  bands?: BandSpec[];
  /** Use a source file's GDAL metadata instead of building a new one. */
  gdalMetadata?: string | null;
  /** Dataset-level GDAL metadata items, such as the Sentinel-2 BOA offset that was applied. */
  datasetItems?: { name: string; value: string; role?: string }[];
  overviews?: boolean;
  skipStatistics?: boolean;
};

const BYTE = 1;
const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const DOUBLE = 12;

let tagsReady = false;

/** Teach geotiff.js to read the GDAL tags this writer emits. */
export function ensureGdalTags(): void {
  if (tagsReady) return;
  tagsReady = true;
  registerTag(42112, "GDAL_METADATA", "ASCII", false, true);
  registerTag(42113, "GDAL_NODATA", "ASCII", false, true);
}

type Field = { tag: number; type: number; data: Uint8Array };

export function writeGeoTiff(options: GeoTiffOptions): ArrayBuffer {
  ensureGdalTags();
  const levels = [levelFrom(options)];
  if (options.overviews !== false) {
    let current = levels[0]!;
    if (current.width >= 2 && current.height >= 2) {
      const reduced = decimate(current.samples, current.width, current.height, options.channels, options.nodata);
      levels.push({
        ...current,
        samples: reduced.samples,
        width: reduced.width,
        height: reduced.height,
        pixelX: current.pixelX * 2,
        pixelY: current.pixelY * 2,
        overview: true,
      });
    }
  }
  const plans = levels.map((level) => planLevel(level, options));
  let cursor = 8;
  for (const plan of plans) {
    plan.ifdStart = cursor;
    cursor += plan.ifdBytes + plan.overflowBytes;
    plan.pixelStart = cursor;
    cursor += plan.pixels.byteLength;
  }
  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index]!;
    plan.next = index + 1 < plans.length ? plans[index + 1]!.ifdStart : 0;
    const strip = plan.fields.find((field) => field.tag === 273);
    if (strip) new DataView(strip.data.buffer).setUint32(0, plan.pixelStart, true);
  }
  const out = new Uint8Array(cursor);
  const view = new DataView(out.buffer);
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, plans[0]?.ifdStart ?? 8, true);
  for (const plan of plans) writeIfd(out, plan);
  return out.buffer;
}

export function encodeSamples(samples: ArrayLike<number>, kind: SampleKind): Uint8Array {
  return encodePixels(samples, kind);
}

/** Header for an uncompressed striped GeoTIFF. Pixel bytes are appended after `header`. */
export function planStripedGeoTiff(options: Omit<GeoTiffOptions, "samples" | "overviews" | "gdalMetadata"> & { rowsPerStrip: number }): {
  header: Uint8Array;
  totalBytes: number;
} {
  const rowsPerStrip = Math.max(1, Math.min(options.rowsPerStrip, options.height));
  const stripCount = Math.ceil(options.height / rowsPerStrip);
  const bytesPerPixel = options.channels * bytesPer(options.kind);
  const counts: number[] = [];
  for (let index = 0; index < stripCount; index += 1) {
    const rows = Math.min(rowsPerStrip, options.height - index * rowsPerStrip);
    counts.push(rows * options.width * bytesPerPixel);
  }
  const offsetField = longField(273, Array.from({ length: stripCount }, () => 0));
  const countField = longField(279, counts);
  const colors = bandColors(options.bands, options.channels);
  const { photo, extra } = photometric(colors, options.channels);
  const fields: Field[] = [
    numberField(256, options.width),
    numberField(257, options.height),
    shortField(258, Array.from({ length: options.channels }, () => bits(options.kind))),
    shortField(259, [1]),
    shortField(262, [photo]),
    offsetField,
    shortField(277, [options.channels]),
    numberField(278, rowsPerStrip),
    countField,
    shortField(284, [1]),
    shortField(339, Array.from({ length: options.channels }, () => sampleFormat(options.kind))),
    doubleField(33550, [options.pixelX, options.pixelY, 0]),
    doubleField(33922, [0, 0, 0, options.originX, options.originY, 0]),
    shortField(34735, geoDirectory(options.epsg, options.citation)),
  ];
  if (extra.length > 0) fields.push(byteField(338, extra));
  if (options.description) fields.push(asciiField(270, options.description));
  if (options.citation) fields.push(asciiField(34737, options.citation));
  const metadata = metadataXml({ ...options, samples: [], skipStatistics: true });
  if (metadata) fields.push(asciiField(42112, metadata));
  if (options.nodata != null) fields.push(asciiField(42113, options.nodata === "nan" ? "nan" : formatNumber(options.nodata)));
  fields.sort((a, b) => a.tag - b.tag);
  let overflow = 0;
  for (const field of fields) if (field.data.byteLength > 4) overflow += field.data.byteLength + (field.data.byteLength & 1);
  const ifdBytes = 2 + fields.length * 12 + 4;
  const pixelStart = 8 + ifdBytes + overflow;
  let cursor = pixelStart;
  const view = new DataView(offsetField.data.buffer);
  counts.forEach((_, index) => {
    view.setUint32(index * 4, cursor, true);
    cursor += counts[index] ?? 0;
  });
  const header = new Uint8Array(pixelStart);
  const headerView = new DataView(header.buffer);
  header[0] = 0x49;
  header[1] = 0x49;
  headerView.setUint16(2, 42, true);
  headerView.setUint32(4, 8, true);
  writeIfd(header, { fields, pixels: new Uint8Array(), ifdBytes, overflowBytes: overflow, ifdStart: 8, pixelStart: 0, next: 0 });
  return { header, totalBytes: cursor };
}

/** Tiled, deflate-compressed float GeoTIFF. Tile bytes are appended after `header` in tile order. */
export function planTiledGeoTiff(options: Omit<GeoTiffOptions, "samples" | "overviews" | "gdalMetadata"> & {
  tileWidth: number;
  tileHeight: number;
  tileByteCounts: number[];
}): { header: Uint8Array; totalBytes: number } {
  const tilesX = Math.ceil(options.width / options.tileWidth);
  const tilesY = Math.ceil(options.height / options.tileHeight);
  if (options.tileByteCounts.length !== tilesX * tilesY) throw new Error("Tile count does not match the image.");
  const offsetField = longField(324, Array.from({ length: options.tileByteCounts.length }, () => 0));
  const countField = longField(325, options.tileByteCounts);
  const colors = bandColors(options.bands, options.channels);
  const { photo, extra } = photometric(colors, options.channels);
  const fields: Field[] = [
    numberField(256, options.width),
    numberField(257, options.height),
    shortField(258, Array.from({ length: options.channels }, () => bits(options.kind))),
    shortField(259, [8]),
    shortField(262, [photo]),
    shortField(277, [options.channels]),
    shortField(284, [1]),
    shortField(317, [3]),
    numberField(322, options.tileWidth),
    numberField(323, options.tileHeight),
    offsetField,
    countField,
    shortField(339, Array.from({ length: options.channels }, () => sampleFormat(options.kind))),
    doubleField(33550, [options.pixelX, options.pixelY, 0]),
    doubleField(33922, [0, 0, 0, options.originX, options.originY, 0]),
    shortField(34735, geoDirectory(options.epsg, options.citation)),
  ];
  if (extra.length > 0) fields.push(byteField(338, extra));
  if (options.description) fields.push(asciiField(270, options.description));
  if (options.citation) fields.push(asciiField(34737, options.citation));
  const metadata = metadataXml({ ...options, samples: [], skipStatistics: true });
  if (metadata) fields.push(asciiField(42112, metadata));
  if (options.nodata != null) fields.push(asciiField(42113, options.nodata === "nan" ? "nan" : formatNumber(options.nodata)));
  fields.sort((a, b) => a.tag - b.tag);
  let overflow = 0;
  for (const field of fields) if (field.data.byteLength > 4) overflow += field.data.byteLength + (field.data.byteLength & 1);
  const ifdBytes = 2 + fields.length * 12 + 4;
  const headerLength = 8 + ifdBytes + overflow;
  let cursor = headerLength;
  const view = new DataView(offsetField.data.buffer);
  options.tileByteCounts.forEach((count, index) => {
    view.setUint32(index * 4, cursor, true);
    cursor += count;
  });
  const header = new Uint8Array(headerLength);
  const headerView = new DataView(header.buffer);
  header[0] = 0x49;
  header[1] = 0x49;
  headerView.setUint16(2, 42, true);
  headerView.setUint32(4, 8, true);
  writeIfd(header, { fields, pixels: new Uint8Array(), ifdBytes, overflowBytes: overflow, ifdStart: 8, pixelStart: 0, next: 0 });
  return { header, totalBytes: cursor };
}

type Level = {
  samples: ArrayLike<number>;
  width: number;
  height: number;
  pixelX: number;
  pixelY: number;
  originX: number;
  originY: number;
  overview: boolean;
};

function levelFrom(options: GeoTiffOptions): Level {
  return {
    samples: options.samples,
    width: options.width,
    height: options.height,
    pixelX: options.pixelX,
    pixelY: options.pixelY,
    originX: options.originX,
    originY: options.originY,
    overview: false,
  };
}

type Plan = {
  fields: Field[];
  pixels: Uint8Array;
  ifdBytes: number;
  overflowBytes: number;
  ifdStart: number;
  pixelStart: number;
  next: number;
};

function planLevel(level: Level, options: GeoTiffOptions): Plan {
  const colors = bandColors(options.bands, options.channels);
  const { photo, extra } = photometric(colors, options.channels);
  const fields: Field[] = [
    numberField(256, level.width),
    numberField(257, level.height),
    shortField(258, Array.from({ length: options.channels }, () => bits(options.kind))),
    shortField(259, [1]),
    shortField(262, [photo]),
    longField(273, [0]),
    shortField(277, [options.channels]),
    numberField(278, level.height),
    longField(279, [level.width * level.height * options.channels * bytesPer(options.kind)]),
    shortField(284, [1]),
    shortField(339, Array.from({ length: options.channels }, () => sampleFormat(options.kind))),
    doubleField(33550, [level.pixelX, level.pixelY, 0]),
    doubleField(33922, [0, 0, 0, level.originX, level.originY, 0]),
    shortField(34735, geoDirectory(options.epsg, options.citation)),
  ];
  if (level.overview) fields.push(longField(254, [1]));
  if (extra.length > 0) fields.push(byteField(338, extra));
  if (options.description) fields.push(asciiField(270, options.description));
  if (options.citation) fields.push(asciiField(34737, options.citation));
  const metadata = level.overview ? null : metadataXml(options);
  if (metadata) fields.push(asciiField(42112, metadata));
  if (options.nodata != null) fields.push(asciiField(42113, options.nodata === "nan" ? "nan" : formatNumber(options.nodata)));
  fields.sort((a, b) => a.tag - b.tag);
  let overflow = 0;
  for (const field of fields) if (field.data.byteLength > 4) overflow += field.data.byteLength + (field.data.byteLength & 1);
  return {
    fields,
    pixels: encodePixels(level.samples, options.kind),
    ifdBytes: 2 + fields.length * 12 + 4,
    overflowBytes: overflow,
    ifdStart: 0,
    pixelStart: 0,
    next: 0,
  };
}

function writeIfd(out: Uint8Array, plan: Plan) {
  const view = new DataView(out.buffer);
  let offset = plan.ifdStart;
  view.setUint16(offset, plan.fields.length, true);
  offset += 2;
  let overflow = plan.ifdStart + plan.ifdBytes;
  for (const field of plan.fields) {
    view.setUint16(offset, field.tag, true);
    view.setUint16(offset + 2, field.type, true);
    view.setUint32(offset + 4, countOf(field), true);
    if (field.data.byteLength <= 4) {
      out.set(field.data, offset + 8);
    } else {
      view.setUint32(offset + 8, overflow, true);
      out.set(field.data, overflow);
      overflow += field.data.byteLength + (field.data.byteLength & 1);
    }
    offset += 12;
  }
  view.setUint32(plan.ifdStart + 2 + plan.fields.length * 12, plan.next, true);
  out.set(plan.pixels, plan.pixelStart);
}

function countOf(field: Field): number {
  if (field.type === ASCII || field.type === BYTE) return field.data.byteLength;
  if (field.type === SHORT) return field.data.byteLength / 2;
  if (field.type === LONG) return field.data.byteLength / 4;
  return field.data.byteLength / 8;
}

function numberField(tag: number, value: number): Field {
  return value > 65535 ? longField(tag, [value]) : shortField(tag, [value]);
}

function shortField(tag: number, values: number[]): Field {
  const data = new Uint8Array(values.length * 2);
  const view = new DataView(data.buffer);
  values.forEach((value, index) => view.setUint16(index * 2, value, true));
  return { tag, type: SHORT, data };
}

function longField(tag: number, values: number[]): Field {
  const data = new Uint8Array(values.length * 4);
  const view = new DataView(data.buffer);
  values.forEach((value, index) => view.setUint32(index * 4, value, true));
  return { tag, type: LONG, data };
}

function doubleField(tag: number, values: number[]): Field {
  const data = new Uint8Array(values.length * 8);
  const view = new DataView(data.buffer);
  values.forEach((value, index) => view.setFloat64(index * 8, value, true));
  return { tag, type: DOUBLE, data };
}

function byteField(tag: number, values: number[]): Field {
  return { tag, type: BYTE, data: Uint8Array.from(values) };
}

function asciiField(tag: number, text: string): Field {
  const data = new Uint8Array(text.length + 1);
  for (let index = 0; index < text.length; index += 1) data[index] = text.charCodeAt(index) & 255;
  return { tag, type: ASCII, data };
}

function encodePixels(samples: ArrayLike<number>, kind: SampleKind): Uint8Array {
  const size = bytesPer(kind);
  const out = new Uint8Array(samples.length * size);
  const view = new DataView(out.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] ?? 0;
    const offset = index * size;
    if (kind === "uint8") view.setUint8(offset, value);
    else if (kind === "uint16") view.setUint16(offset, value, true);
    else if (kind === "int16") view.setInt16(offset, value, true);
    else view.setFloat32(offset, value, true);
  }
  return out;
}

function bytesPer(kind: SampleKind): number {
  if (kind === "uint8") return 1;
  if (kind === "float32") return 4;
  return 2;
}

function bits(kind: SampleKind): number {
  return bytesPer(kind) * 8;
}

function sampleFormat(kind: SampleKind): number {
  if (kind === "float32") return 3;
  if (kind === "int16") return 2;
  return 1;
}

function bandColors(bands: BandSpec[] | undefined, channels: number): ColorName[] {
  if (bands && bands.length === channels) return bands.map((band) => band.color);
  if (channels === 3) return ["Red", "Green", "Blue"];
  return Array.from({ length: channels }, () => "Gray" as const);
}

function photometric(colors: ColorName[], channels: number): { photo: number; extra: number[] } {
  if (channels >= 3 && colors[0] === "Red" && colors[1] === "Green" && colors[2] === "Blue") {
    return { photo: 2, extra: Array.from({ length: channels - 3 }, () => 0) };
  }
  return { photo: channels > 1 ? 1 : 1, extra: channels > 1 ? Array.from({ length: channels - 1 }, () => 0) : [] };
}

function geoDirectory(epsg: number, citation?: string): number[] {
  const geographic = epsg === 4326;
  const keys = [
    [1024, 0, 1, geographic ? 2 : 1],
    [1025, 0, 1, 1],
  ];
  if (citation) keys.push([1026, 34737, citation.length + 1, 0]);
  keys.push(geographic ? [2048, 0, 1, 4326] : [3072, 0, 1, epsg]);
  return [1, 1, 0, keys.length, ...keys.flat()];
}

function metadataXml(options: GeoTiffOptions): string | null {
  if (options.gdalMetadata) return options.gdalMetadata.replace(/\0+$/, "");
  const bands = options.bands ?? [];
  if (bands.length === 0 && options.channels < 1) return null;
  const stats = options.skipStatistics ? [] : bandStatistics(options.samples, options.width, options.height, options.channels, options.nodata);
  const items: string[] = [];
  for (const entry of options.datasetItems ?? []) items.push(item(entry.name, "", entry.role ?? "", xml(entry.value)));
  for (let index = 0; index < options.channels; index += 1) {
    const band = bands[index];
    const sample = ` sample="${index}"`;
    if (band?.description) items.push(item("DESCRIPTION", sample, "description", xml(band.description)));
    if (band?.color) items.push(item("COLORINTERP", sample, "colorinterp", band.color));
    if (band?.scale != null) items.push(item("SCALE", sample, "scale", formatNumber(band.scale)));
    if (band?.offset != null) items.push(item("OFFSET", sample, "offset", formatNumber(band.offset)));
    if (band?.units) items.push(item("UNITS", sample, "unit", xml(band.units)));
    const stat = stats[index];
    if (!stat) continue;
    items.push(item("STATISTICS_MINIMUM", sample, "", formatNumber(stat.min)));
    items.push(item("STATISTICS_MAXIMUM", sample, "", formatNumber(stat.max)));
    items.push(item("STATISTICS_MEAN", sample, "", formatNumber(stat.mean)));
    items.push(item("STATISTICS_STDDEV", sample, "", formatNumber(stat.std)));
  }
  if (items.length === 0) return null;
  return `<GDALMetadata>${items.join("")}</GDALMetadata>`;
}

function item(name: string, sample: string, role: string, value: string): string {
  const roleAttr = role ? ` role="${role}"` : "";
  return `<Item name="${name}"${sample}${roleAttr}>${value}</Item>`;
}

export function bandStatistics(
  samples: ArrayLike<number>,
  width: number,
  height: number,
  channels: number,
  nodata: number | "nan" | undefined,
): { min: number; max: number; mean: number; std: number }[] {
  const plane = width * height;
  return Array.from({ length: channels }, (_, channel) => {
    let count = 0;
    let sum = 0;
    let sumSq = 0;
    let min = Infinity;
    let max = -Infinity;
    const base = channel * plane;
    for (let index = 0; index < plane; index += 1) {
      const value = samples[base + index] ?? 0;
      if (ignored(value, nodata)) continue;
      count += 1;
      sum += value;
      sumSq += value * value;
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (count === 0) return { min: 0, max: 0, mean: 0, std: 0 };
    const mean = sum / count;
    return { min, max, mean, std: Math.sqrt(Math.max(0, sumSq / count - mean * mean)) };
  });
}

function ignored(value: number, nodata: number | "nan" | undefined): boolean {
  if (!Number.isFinite(value)) return true;
  if (nodata == null) return false;
  if (nodata === "nan") return false;
  return value === nodata;
}

function decimate(
  samples: ArrayLike<number>,
  width: number,
  height: number,
  channels: number,
  nodata: number | "nan" | undefined,
): { samples: Float64Array; width: number; height: number } {
  const outWidth = Math.max(1, Math.floor(width / 2));
  const outHeight = Math.max(1, Math.floor(height / 2));
  const out = new Float64Array(channels * outWidth * outHeight);
  const plane = width * height;
  const outPlane = outWidth * outHeight;
  for (let channel = 0; channel < channels; channel += 1) {
    for (let y = 0; y < outHeight; y += 1) {
      for (let x = 0; x < outWidth; x += 1) {
        let sum = 0;
        let count = 0;
        for (let row = y * 2; row < Math.min(height, y * 2 + 2); row += 1) {
          for (let column = x * 2; column < Math.min(width, x * 2 + 2); column += 1) {
            const value = samples[channel * plane + row * width + column] ?? 0;
            if (ignored(value, nodata)) continue;
            sum += value;
            count += 1;
          }
        }
        const empty = nodata == null || nodata === "nan" ? 0 : nodata;
        out[channel * outPlane + y * outWidth + x] = count > 0 ? sum / count : empty;
      }
    }
  }
  return { samples: out, width: outWidth, height: outHeight };
}

function xml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "nan";
  const rounded = Math.round(value * 1e8) / 1e8;
  return String(rounded);
}
