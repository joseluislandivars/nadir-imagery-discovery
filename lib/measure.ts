import area from "@turf/area";
import { lineString, polygon } from "@turf/helpers";
import length from "@turf/length";

export type MeasureMode = "distance" | "area" | "point";
export type DistanceUnit = "m" | "km" | "ft" | "mi" | "nmi";
export type AreaUnit = "m2" | "ha" | "km2" | "ac" | "ft2" | "mi2";
export type LngLat = [number, number];

const METERS: Record<DistanceUnit, number> = {
  m: 1,
  km: 1000,
  ft: 0.3048,
  mi: 1609.344,
  nmi: 1852,
};

const SQUARE_METERS: Record<AreaUnit, number> = {
  m2: 1,
  ha: 10_000,
  km2: 1_000_000,
  ac: 4046.8564224,
  ft2: 0.09290304,
  mi2: 2_589_988.110336,
};

export const DISTANCE_UNITS: { id: DistanceUnit; label: string }[] = [
  { id: "m", label: "m" },
  { id: "km", label: "km" },
  { id: "ft", label: "ft" },
  { id: "mi", label: "mi" },
  { id: "nmi", label: "nmi" },
];

export const AREA_UNITS: { id: AreaUnit; label: string }[] = [
  { id: "m2", label: "m²" },
  { id: "ha", label: "ha" },
  { id: "km2", label: "km²" },
  { id: "ac", label: "ac" },
  { id: "ft2", label: "ft²" },
  { id: "mi2", label: "mi²" },
];

export function geodesicLengthMeters(coordinates: LngLat[]): number {
  if (coordinates.length < 2) return 0;
  return length(lineString(coordinates), { units: "meters" });
}

export function geodesicAreaSquareMeters(ring: LngLat[]): number {
  const closed = closeRing(ring);
  if (closed.length < 4) return 0;
  return area(polygon([closed]));
}

export function formatDistance(meters: number, unit: DistanceUnit): string {
  return formatQuantity(meters / METERS[unit], unit === "nmi" ? "nmi" : unit);
}

export function formatArea(squareMeters: number, unit: AreaUnit): string {
  const label = AREA_UNITS.find((item) => item.id === unit)?.label ?? unit;
  return formatQuantity(squareMeters / SQUARE_METERS[unit], label);
}

export function distanceReadout(points: LngLat[], cursor: LngLat | null, unit: DistanceUnit, finished: boolean): string | null {
  const live = !finished && cursor ? cursor : null;
  if (live && points.length >= 1) {
    const last = points[points.length - 1];
    if (!last) return null;
    const total = geodesicLengthMeters([...points, live]);
    const segment = geodesicLengthMeters([last, live]);
    return `${formatDistance(total, unit)}\nsegment ${formatDistance(segment, unit)}`;
  }
  if (points.length < 2) return null;
  return formatDistance(geodesicLengthMeters(points), unit);
}

export function areaReadout(
  points: LngLat[],
  cursor: LngLat | null,
  areaUnit: AreaUnit,
  distanceUnit: DistanceUnit,
  finished: boolean,
): string | null {
  const ring = !finished && cursor ? [...points, cursor] : points.slice();
  if (ring.length < 3) return null;
  const closed = closeRing(ring);
  return `${formatArea(geodesicAreaSquareMeters(closed), areaUnit)}\n${formatDistance(geodesicLengthMeters(closed), distanceUnit)}`;
}

export function pointReadout(lng: number, lat: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}\n${formatDms(lat, lng)}\n${formatUtm(lat, lng)}`;
}

export function formatDms(lat: number, lng: number): string {
  return `${dms(lat, "N", "S")}, ${dms(lng, "E", "W")}`;
}

export function formatUtm(lat: number, lng: number): string {
  const utm = utmOf(lat, lng);
  return `${utm.zone}${utm.hemisphere} ${Math.round(utm.easting)} ${Math.round(utm.northing)}`;
}

/** A right-click ends the measurement and is not itself a vertex. */
export function measureAfterContextMenu(points: LngLat[]): { points: LngLat[]; finished: true; open: false } {
  return { points: points.map((point) => [point[0], point[1]]), finished: true, open: false };
}

export function measureFeatures(
  mode: MeasureMode,
  points: LngLat[],
  cursor: LngLat | null,
  finished: boolean,
): GeoJSON.FeatureCollection {
  const path = mode === "point" || finished || !cursor ? points.slice() : [...points, cursor];
  const features: GeoJSON.Feature[] = [];
  if (mode === "point" && points.length === 1 && points[0]) {
    features.push(feature("shape", { type: "Point", coordinates: points[0] }));
  } else if (mode === "point" && points.length > 1) {
    features.push(feature("shape", { type: "MultiPoint", coordinates: points }));
  } else if (mode === "area" && path.length >= 3) {
    features.push(feature("shape", { type: "Polygon", coordinates: [closeRing(path)] }));
  } else if (path.length >= 2) {
    features.push(feature("shape", { type: "LineString", coordinates: path }));
  }
  if (points.length > 0) features.push(feature("vertices", { type: "MultiPoint", coordinates: points }));
  return { type: "FeatureCollection", features };
}

export function measureAnchor(mode: MeasureMode, points: LngLat[], cursor: LngLat | null, finished: boolean): LngLat | null {
  const path = mode === "point" || finished || !cursor ? points : [...points, cursor];
  if (path.length === 0) return null;
  if (mode === "area" && path.length >= 3) {
    const ring = closeRing(path).slice(0, -1);
    const lng = ring.reduce((sum, position) => sum + position[0], 0) / ring.length;
    const lat = ring.reduce((sum, position) => sum + position[1], 0) / ring.length;
    return [lng, lat];
  }
  return path[path.length - 1] ?? null;
}

export function measureLabel(
  mode: MeasureMode,
  points: LngLat[],
  cursor: LngLat | null,
  finished: boolean,
  distanceUnit: DistanceUnit,
  areaUnit: AreaUnit,
): string | null {
  const last = points[points.length - 1];
  if (mode === "point") return last ? pointReadout(last[0], last[1]) : null;
  if (mode === "area") return areaReadout(points, cursor, areaUnit, distanceUnit, finished);
  return distanceReadout(points, cursor, distanceUnit, finished);
}

function closeRing(ring: LngLat[]): LngLat[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last) return ring;
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, first];
}

function feature(kind: string, geometry: GeoJSON.Geometry): GeoJSON.Feature {
  return { type: "Feature", properties: { kind }, geometry };
}

function formatQuantity(value: number, suffix: string): string {
  if (!Number.isFinite(value)) return `0 ${suffix}`;
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return `${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${suffix}`;
}

function dms(value: number, positive: string, negative: string): string {
  const sign = value < 0 ? negative : positive;
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minutesFull = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesFull);
  const seconds = (minutesFull - minutes) * 60;
  const shown = seconds.toFixed(1);
  return `${degrees}° ${String(minutes).padStart(2, "0")}' ${shown.padStart(4, "0")}" ${sign}`;
}

/** WGS84 UTM. Zone exceptions follow the standard Norway and Svalbard rules. */
export function utmOf(latDeg: number, lngDeg: number): { zone: number; hemisphere: "N" | "S"; easting: number; northing: number } {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  let zone = Math.floor((lngDeg + 180) / 6) + 1;
  if (latDeg >= 56 && latDeg < 64 && lngDeg >= 3 && lngDeg < 12) zone = 32;
  if (latDeg >= 72 && lngDeg >= 0 && lngDeg < 42) {
    if (lngDeg < 9) zone = 31;
    else if (lngDeg < 21) zone = 33;
    else if (lngDeg < 33) zone = 35;
    else zone = 37;
  }
  zone = Math.min(60, Math.max(1, zone));
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lngDeg * Math.PI) / 180;
  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const sin = Math.sin(lat);
  const cos = Math.cos(lat);
  const tan = Math.tan(lat);
  const n = a / Math.sqrt(1 - e2 * sin * sin);
  const t = tan * tan;
  const c = ep2 * cos * cos;
  const aa = (lon - lon0) * cos;
  const m =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * lat -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * lat) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * lat) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * lat));
  let easting =
    k0 *
      n *
      (aa +
        ((1 - t + c) * aa ** 3) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * aa ** 5) / 120) +
    500000;
  let northing =
    k0 *
    (m +
      n *
        tan *
        (aa ** 2 / 2 +
          ((5 - t + 9 * c + 4 * c * c) * aa ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * aa ** 6) / 720));
  if (latDeg < 0) northing += 10_000_000;
  if (!Number.isFinite(easting)) easting = 0;
  if (!Number.isFinite(northing)) northing = 0;
  return { zone, hemisphere: latDeg < 0 ? "S" : "N", easting, northing };
}
