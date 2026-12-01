import JSZip from "jszip";
import { geodesicAreaSquareMeters, geodesicLengthMeters, type LngLat, type MeasureMode } from "@/lib/measure";

export type ExportFormat = "geojson" | "kml" | "shp";

export type ExportGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "LineString"; coordinates: number[][] }
  | { type: "Point"; coordinates: number[] }
  | { type: "MultiPoint"; coordinates: number[][] };

export type ExportFeature = {
  name: "area" | "line" | "point";
  geometry: ExportGeometry;
  properties: Record<string, number>;
};

/** Geometry and attributes for a finished measurement. */
export function measurementFeature(mode: MeasureMode, points: LngLat[]): ExportFeature | null {
  if (mode === "distance") {
    if (points.length < 2) return null;
    return { name: "line", geometry: { type: "LineString", coordinates: points }, properties: lineAttributes(points) };
  }
  if (mode === "area") {
    if (points.length < 3) return null;
    const ring = closeRing(points);
    return {
      name: "area",
      geometry: { type: "Polygon", coordinates: [ring] },
      properties: areaAttributes(geodesicAreaSquareMeters(points), ring as LngLat[]),
    };
  }
  if (points.length === 1 && points[0]) {
    const [lon, lat] = points[0];
    return { name: "point", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { lon, lat } };
  }
  if (points.length > 1) return { name: "point", geometry: { type: "MultiPoint", coordinates: points }, properties: { lon: points[0]?.[0] ?? 0, lat: points[0]?.[1] ?? 0 } };
  return null;
}

const SQ_METERS_PER_ACRE = 4046.8564224;
const METERS_PER_FOOT = 0.3048;

export function lineAttributes(points: LngLat[]): Record<string, number> {
  const length = geodesicLengthMeters(points);
  return { length_m: round(length), length_ft: round(length / METERS_PER_FOOT) };
}

export function areaAttributes(areaSquareMeters: number, ring: LngLat[]): Record<string, number> {
  return {
    area_m2: round(areaSquareMeters),
    perimeter_m: round(geodesicLengthMeters(closeRing(ring) as LngLat[])),
    acres: round(areaSquareMeters / SQ_METERS_PER_ACRE, 4),
  };
}

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

const WGS84 =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.017453292519943295]]';

export function geometryFile(feature: ExportFeature, format: ExportFormat): Promise<{ filename: string; blob: Blob }> {
  if (format === "geojson") return Promise.resolve(textFile(feature.name, "geojson", "application/geo+json", geojson(feature)));
  if (format === "kml") return Promise.resolve(textFile(feature.name, "kml", "application/vnd.google-earth.kml+xml", kml(feature)));
  return shapefileZip(feature);
}

function textFile(name: string, extension: string, type: string, contents: string): { filename: string; blob: Blob } {
  return { filename: `${name}.${extension}`, blob: new Blob([contents], { type }) };
}

export function geojson(feature: ExportFeature): string {
  return JSON.stringify({ type: "Feature", properties: feature.properties, geometry: feature.geometry });
}

export function kml(feature: ExportFeature): string {
  const data = Object.entries(feature.properties)
    .map(([key, value]) => `<Data name="${xml(key)}"><value>${xml(String(value))}</value></Data>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>${xml(feature.name)}</name><ExtendedData>${data}</ExtendedData>${kmlGeometry(feature.geometry)}</Placemark></Document></kml>`;
}

function kmlGeometry(geometry: ExportGeometry): string {
  if (geometry.type === "LineString") return `<LineString><coordinates>${coordinates(geometry.coordinates)}</coordinates></LineString>`;
  if (geometry.type === "Point") return `<Point><coordinates>${pair(geometry.coordinates)}</coordinates></Point>`;
  if (geometry.type === "MultiPoint") {
    return `<MultiGeometry>${geometry.coordinates.map((position) => `<Point><coordinates>${pair(position)}</coordinates></Point>`).join("")}</MultiGeometry>`;
  }
  const [outer, ...holes] = geometry.coordinates;
  const inner = holes.map((ring) => `<innerBoundaryIs><LinearRing><coordinates>${coordinates(ring)}</coordinates></LinearRing></innerBoundaryIs>`).join("");
  return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordinates(outer ?? [])}</coordinates></LinearRing></outerBoundaryIs>${inner}</Polygon>`;
}

function coordinates(ring: number[][]): string {
  return ring.map((position) => pair(position)).join(" ");
}

function pair(position: number[]): string {
  return `${position[0]},${position[1]},0`;
}

function xml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char] ?? char);
}

async function shapefileZip(feature: ExportFeature): Promise<{ filename: string; blob: Blob }> {
  const files = shapefileParts(feature);
  const zip = new JSZip();
  zip.file(`${feature.name}.shp`, files.shp);
  zip.file(`${feature.name}.shx`, files.shx);
  zip.file(`${feature.name}.dbf`, files.dbf);
  zip.file(`${feature.name}.prj`, files.prj);
  const blob = await zip.generateAsync({ type: "blob" });
  return { filename: `${feature.name}.zip`, blob };
}

export function shapefileParts(feature: ExportFeature): { shp: Uint8Array; shx: Uint8Array; dbf: Uint8Array; prj: string } {
  const shape = shapeRecord(feature.geometry);
  const shp = new Uint8Array(100 + 8 + shape.content.length);
  const shx = new Uint8Array(108);
  writeHeader(shp, shp.length / 2, shape.kind, shape.box);
  writeHeader(shx, shx.length / 2, shape.kind, shape.box);
  const view = new DataView(shp.buffer);
  view.setInt32(100, 1, false);
  view.setInt32(104, shape.content.length / 2, false);
  shp.set(shape.content, 108);
  const index = new DataView(shx.buffer);
  index.setInt32(100, 50, false);
  index.setInt32(104, shape.content.length / 2, false);
  return { shp, shx, dbf: dbf(feature.properties), prj: WGS84 };
}

function shapeRecord(geometry: ExportGeometry): { kind: number; box: [number, number, number, number]; content: Uint8Array } {
  if (geometry.type === "Point") {
    const box = bounds([geometry.coordinates]);
    const content = new Uint8Array(20);
    const view = new DataView(content.buffer);
    view.setInt32(0, 1, true);
    view.setFloat64(4, geometry.coordinates[0] ?? 0, true);
    view.setFloat64(12, geometry.coordinates[1] ?? 0, true);
    return { kind: 1, box, content };
  }
  if (geometry.type === "MultiPoint") {
    return packedPoints(8, geometry.coordinates);
  }
  const rings = geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates.map((ring, index) => wind(closeRing(ring), index === 0));
  const points = rings.flat();
  const box = bounds(points);
  const content = new Uint8Array(44 + rings.length * 4 + points.length * 16);
  const view = new DataView(content.buffer);
  view.setInt32(0, geometry.type === "LineString" ? 3 : 5, true);
  writeBox(view, 4, box);
  view.setInt32(36, rings.length, true);
  view.setInt32(40, points.length, true);
  let part = 0;
  rings.forEach((ring, index) => {
    view.setInt32(44 + index * 4, part, true);
    part += ring.length;
  });
  writePoints(view, 44 + rings.length * 4, points);
  return { kind: geometry.type === "LineString" ? 3 : 5, box, content };
}

function packedPoints(kind: number, points: number[][]): { kind: number; box: [number, number, number, number]; content: Uint8Array } {
  const box = bounds(points);
  const content = new Uint8Array(40 + points.length * 16);
  const view = new DataView(content.buffer);
  view.setInt32(0, kind, true);
  writeBox(view, 4, box);
  view.setInt32(36, points.length, true);
  writePoints(view, 40, points);
  return { kind, box, content };
}

function writeBox(view: DataView, offset: number, box: [number, number, number, number]) {
  view.setFloat64(offset, box[0], true);
  view.setFloat64(offset + 8, box[1], true);
  view.setFloat64(offset + 16, box[2], true);
  view.setFloat64(offset + 24, box[3], true);
}

function writePoints(view: DataView, offset: number, points: number[][]) {
  points.forEach((position, index) => {
    view.setFloat64(offset + index * 16, position[0] ?? 0, true);
    view.setFloat64(offset + index * 16 + 8, position[1] ?? 0, true);
  });
}

function writeHeader(bytes: Uint8Array, words: number, kind: number, box: [number, number, number, number]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setInt32(0, 9994, false);
  view.setInt32(24, words, false);
  view.setInt32(28, 1000, true);
  view.setInt32(32, kind, true);
  view.setFloat64(36, box[0], true);
  view.setFloat64(44, box[1], true);
  view.setFloat64(52, box[2], true);
  view.setFloat64(60, box[3], true);
}

function dbf(properties: Record<string, number>): Uint8Array {
  const fields = Object.entries(properties);
  const header = 32 + fields.length * 32 + 1;
  const record = 1 + fields.length * 18;
  const bytes = new Uint8Array(header + record + 1);
  const view = new DataView(bytes.buffer);
  bytes[0] = 3;
  view.setUint32(4, 1, true);
  view.setUint16(8, header, true);
  view.setUint16(10, record, true);
  fields.forEach(([name], index) => {
    const offset = 32 + index * 32;
    const field = name.slice(0, 10);
    for (let i = 0; i < field.length; i += 1) bytes[offset + i] = field.charCodeAt(i);
    bytes[offset + 11] = 78;
    const decimals = name === "lat" || name === "lon" ? 6 : name === "acres" ? 4 : 2;
    bytes[offset + 16] = 18;
    bytes[offset + 17] = decimals;
  });
  bytes[header - 1] = 13;
  bytes[header] = 32;
  fields.forEach(([name, value], index) => {
    const decimals = name === "lat" || name === "lon" ? 6 : name === "acres" ? 4 : 2;
    const shown = value.toFixed(decimals).slice(0, 18).padStart(18, " ");
    const start = header + 1 + index * 18;
    for (let i = 0; i < shown.length; i += 1) bytes[start + i] = shown.charCodeAt(i);
  });
  bytes[bytes.length - 1] = 26;
  return bytes;
}

function closeRing(ring: number[][]): number[][] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last || (first[0] === last[0] && first[1] === last[1])) return ring;
  return [...ring, first];
}

function wind(ring: number[][], clockwise: boolean): number[][] {
  const area = signedArea(ring);
  const isClockwise = area < 0;
  if (isClockwise === clockwise) return ring;
  const open = ring.slice(0, -1).reverse();
  const first = open[0];
  return first ? [...open, first] : ring;
}

function signedArea(ring: number[][]): number {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const a = ring[index];
    const b = ring[index + 1];
    if (!a || !b) continue;
    sum += (a[0] ?? 0) * (b[1] ?? 0) - (b[0] ?? 0) * (a[1] ?? 0);
  }
  return sum / 2;
}

function bounds(points: number[][]): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const position of points) {
    west = Math.min(west, position[0] ?? 0);
    east = Math.max(east, position[0] ?? 0);
    south = Math.min(south, position[1] ?? 0);
    north = Math.max(north, position[1] ?? 0);
  }
  return [west, south, east, north];
}
