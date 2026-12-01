import type { AreaGeometry, BBox, GeoPolygon, Position } from "@/lib/types";

export const MAX_AREA_KM2 = 40_000;
export const MAX_COORDINATES = 2_000;

export class AreaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AreaError";
  }
}

export function geometryBBox(geometry: AreaGeometry): BBox {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const position of eachPosition(geometry)) {
    west = Math.min(west, position[0]);
    east = Math.max(east, position[0]);
    south = Math.min(south, position[1]);
    north = Math.max(north, position[1]);
  }
  return [west, south, east, north];
}

export function bboxesIntersect(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function bboxPolygon(bbox: BBox): GeoPolygon {
  const [west, south, east, north] = bbox;
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}

export function boxAround(lng: number, lat: number, halfKm: number): GeoPolygon {
  const safeLat = Math.max(-85, Math.min(85, lat));
  const dLat = halfKm / 110.574;
  const cos = Math.cos((safeLat * Math.PI) / 180);
  const dLng = halfKm / (111.32 * Math.max(0.25, Math.abs(cos)));
  return bboxPolygon([
    clamp(lng - dLng, -180, 180),
    clamp(safeLat - dLat, -85, 85),
    clamp(lng + dLng, -180, 180),
    clamp(safeLat + dLat, -85, 85),
  ]);
}

export function ringAreaSquareMeters(ring: Position[]): number {
  if (ring.length < 4) return 0;
  const radius = 6_378_137;
  let total = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const lon1 = (ring[i][0] * Math.PI) / 180;
    const lat1 = (ring[i][1] * Math.PI) / 180;
    const lon2 = (ring[i + 1][0] * Math.PI) / 180;
    const lat2 = (ring[i + 1][1] * Math.PI) / 180;
    total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.abs((total * radius * radius) / 2);
}

export function areaSquareMeters(geometry: AreaGeometry): number {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  for (const polygon of polygons) {
    if (!polygon[0]) continue;
    total += ringAreaSquareMeters(polygon[0]);
    for (const hole of polygon.slice(1)) total -= ringAreaSquareMeters(hole);
  }
  return Math.max(0, total);
}

export function areaKm2(geometry: AreaGeometry): number {
  return areaSquareMeters(geometry) / 1_000_000;
}

export function centroid(geometry: AreaGeometry): [number, number] {
  const bbox = geometryBBox(geometry);
  return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
}

export function isRectangle(geometry: AreaGeometry): boolean {
  if (geometry.type !== "Polygon" || geometry.coordinates.length !== 1) return false;
  const ring = geometry.coordinates[0];
  if (!ring || ring.length !== 5) return false;
  const [a, b, c, d, e] = ring;
  if (!a || !b || !c || !d || !e) return false;
  if (a[0] !== e[0] || a[1] !== e[1]) return false;
  const lngs = [a[0], b[0], c[0], d[0]];
  const lats = [a[1], b[1], c[1], d[1]];
  return new Set(lngs).size === 2 && new Set(lats).size === 2;
}

export function validateAndCleanGeometry(input: unknown): AreaGeometry {
  const geometry = asAreaGeometry(input);
  const cleaned = simplifyGeometry(geometry, MAX_COORDINATES);
  assertUsable(cleaned);
  return cleaned;
}

export function interpretQuery(
  input: string,
):
  | { type: "coordinates"; lat: number; lng: number }
  | { type: "invalid-coordinates"; message: string }
  | { type: "text" } {
  const trimmed = input.trim();
  const match = trimmed.match(
    /^\s*([+-]?\d+(?:\.\d+)?)\s*([nNsS])?\s*[, ]\s*([+-]?\d+(?:\.\d+)?)\s*([eEwW])?\s*$/,
  );
  if (!match) return { type: "text" };
  let lat = Number(match[1]);
  let lng = Number(match[3]);
  const latHem = match[2]?.toUpperCase();
  const lngHem = match[4]?.toUpperCase();
  if (latHem === "S") lat = -Math.abs(lat);
  if (latHem === "N") lat = Math.abs(lat);
  if (lngHem === "W") lng = -Math.abs(lng);
  if (lngHem === "E") lng = Math.abs(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { type: "invalid-coordinates", message: "Those coordinates are not numbers." };
  }
  if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) {
    return {
      type: "invalid-coordinates",
      message: "Latitude must be between -90 and 90. Put latitude first, then longitude.",
    };
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return {
      type: "invalid-coordinates",
      message: "Latitude must be between -90 and 90, and longitude between -180 and 180.",
    };
  }
  return { type: "coordinates", lat, lng };
}

function assertUsable(geometry: AreaGeometry) {
  const bbox = geometryBBox(geometry);
  if (![...bbox].every(Number.isFinite)) {
    throw new AreaError("The area has invalid coordinates.");
  }
  if (bbox[2] - bbox[0] > 180 || bbox[3] - bbox[1] > 120) {
    throw new AreaError("This area spans too much of the globe. Split it or draw a smaller one.");
  }
  const km2 = areaKm2(geometry);
  if (km2 > MAX_AREA_KM2) {
    throw new AreaError(
      "This area is too large to search. Zoom in or draw a box up to about 200 by 200 km.",
    );
  }
}

function asAreaGeometry(input: unknown): AreaGeometry {
  if (!input || typeof input !== "object") throw new AreaError("The area geometry is missing.");
  const record = input as { type?: unknown; coordinates?: unknown };
  if (record.type !== "Polygon" && record.type !== "MultiPolygon") {
    throw new AreaError("Only polygon areas can be searched.");
  }
  const polygons = record.type === "Polygon" ? [record.coordinates] : record.coordinates;
  if (!Array.isArray(polygons) || polygons.length === 0) {
    throw new AreaError("The polygon has no coordinates.");
  }
  const cleaned = polygons.map((polygon) => {
    if (!Array.isArray(polygon) || polygon.length === 0) {
      throw new AreaError("The polygon has no rings.");
    }
    return polygon.map((ring) => cleanRing(ring));
  });
  if (record.type === "Polygon") {
    const only = cleaned[0];
    if (!only) throw new AreaError("The polygon has no rings.");
    return { type: "Polygon", coordinates: only };
  }
  return { type: "MultiPolygon", coordinates: cleaned };
}

function cleanRing(ring: unknown): Position[] {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new AreaError("A polygon ring needs at least four positions.");
  }
  const positions: Position[] = ring.map((position) => {
    if (!Array.isArray(position) || position.length < 2) {
      throw new AreaError("A coordinate pair is incomplete.");
    }
    const lng = Number(position[0]);
    const lat = Number(position[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      throw new AreaError("A coordinate is not a number.");
    }
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new AreaError(
        "Coordinates must be longitude and latitude in degrees. Export the file as WGS84 (EPSG:4326).",
      );
    }
    return [lng, lat];
  });
  const first = positions[0];
  const last = positions[positions.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) positions.push([first[0], first[1]]);
  return positions;
}

function simplifyGeometry(geometry: AreaGeometry, maxPoints: number): AreaGeometry {
  let tolerance = 0;
  let current = geometry;
  const steps = [0, 0.00005, 0.00015, 0.0004, 0.001, 0.003, 0.01, 0.03];
  for (const step of steps) {
    tolerance = step;
    current = step === 0 ? geometry : mapRings(geometry, (ring) => douglasPeucker(ring, step));
    if (countPositions(current) <= maxPoints) return current;
  }
  const reduced = mapRings(geometry, (ring) => douglasPeucker(ring, tolerance));
  if (countPositions(reduced) > maxPoints * 4) {
    throw new AreaError("This polygon has too many vertices. Simplify it and upload it again.");
  }
  return reduced;
}

function mapRings(geometry: AreaGeometry, fn: (ring: Position[]) => Position[]): AreaGeometry {
  const mapPolygon = (polygon: Position[][]) => {
    const rings = polygon
      .map(fn)
      .filter((ring) => ring.length >= 4);
    if (!rings[0]) throw new AreaError("Simplifying the polygon removed its boundary.");
    return rings;
  };
  if (geometry.type === "Polygon") return { type: "Polygon", coordinates: mapPolygon(geometry.coordinates) };
  const polygons = geometry.coordinates.map(mapPolygon).filter((polygon) => polygon.length > 0);
  if (polygons.length === 0) throw new AreaError("Simplifying the polygon removed its boundary.");
  if (polygons.length === 1 && polygons[0]) return { type: "Polygon", coordinates: polygons[0] };
  return { type: "MultiPolygon", coordinates: polygons };
}

function douglasPeucker(points: Position[], tolerance: number): Position[] {
  if (tolerance <= 0 || points.length < 5) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return points;
  let maxDistance = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const point = points[i];
    if (!point) continue;
    const distance = perpendicularDistance(point, first, last);
    if (distance > maxDistance) {
      maxDistance = distance;
      index = i;
    }
  }
  if (maxDistance <= tolerance) return [first, last];
  const left = douglasPeucker(points.slice(0, index + 1), tolerance);
  const right = douglasPeucker(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

function perpendicularDistance(point: Position, start: Position, end: Position): number {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  return Math.abs(dy * point[0] - dx * point[1] + end[0] * start[1] - end[1] * start[0]) / length;
}

/** Stable key for an area so cloud readings are cached per scene and area, not per scene alone. */
export function aoiCacheKey(geometry: AreaGeometry): string {
  const box = geometryBBox(geometry).map((value) => value.toFixed(4)).join(",");
  const rings = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
  let hash = 2166136261;
  const text = JSON.stringify(rings);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${box}:${(hash >>> 0).toString(36)}`;
}

/** Small box sent to catalogs for a coordinate search. Results are then kept only when the footprint contains the point. */
export function pointSearchGeometry(lng: number, lat: number): GeoPolygon {
  return boxAround(lng, lat, 0.2);
}

export function geometryContainsPoint(geometry: AreaGeometry, lng: number, lat: number): boolean {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((polygon) => polygonContainsPoint(polygon, lng, lat));
}

export function geometriesIntersect(a: AreaGeometry, b: AreaGeometry): boolean {
  if (!bboxesIntersect(geometryBBox(a), geometryBBox(b))) return false;
  const left = a.type === "Polygon" ? [a.coordinates] : a.coordinates;
  const right = b.type === "Polygon" ? [b.coordinates] : b.coordinates;
  return left.some((polygon) => right.some((other) => polygonPairIntersects(polygon, other)));
}

/** Share of the search area that the scene footprint covers, from 0 to 100. */
export function coveragePercent(search: AreaGeometry, footprint: AreaGeometry | null): number {
  if (!footprint || !bboxesIntersect(geometryBBox(search), geometryBBox(footprint))) return 0;
  const [west, south, east, north] = geometryBBox(search);
  if (east - west < 1e-9 || north - south < 1e-9) {
    return geometryContainsPoint(footprint, west, south) ? 100 : 0;
  }
  const steps = 24;
  let inside = 0;
  let covered = 0;
  for (let y = 0; y < steps; y += 1) {
    for (let x = 0; x < steps; x += 1) {
      const lng = west + ((x + 0.5) / steps) * (east - west);
      const lat = south + ((y + 0.5) / steps) * (north - south);
      if (!geometryContainsPoint(search, lng, lat)) continue;
      inside += 1;
      if (geometryContainsPoint(footprint, lng, lat)) covered += 1;
    }
  }
  if (inside === 0) return coverageOfParts(search, footprint);
  return (covered / inside) * 100;
}

function coverageOfParts(search: AreaGeometry, footprint: AreaGeometry): number {
  const polygons = search.type === "Polygon" ? [search.coordinates] : search.coordinates;
  let total = 0;
  let hit = 0;
  for (const polygon of polygons) {
    const ring = polygon[0];
    if (!ring || ring.length < 4) continue;
    let lng = 0;
    let lat = 0;
    const count = ring.length - 1;
    for (let index = 0; index < count; index += 1) {
      const position = ring[index];
      if (!position) continue;
      lng += position[0];
      lat += position[1];
    }
    if (count <= 0) continue;
    total += 1;
    if (geometryContainsPoint(footprint, lng / count, lat / count)) hit += 1;
  }
  return total === 0 ? 0 : (hit / total) * 100;
}

function polygonContainsPoint(polygon: Position[][], lng: number, lat: number): boolean {
  const [outer, ...holes] = polygon;
  if (!outer || !ringContains(outer, lng, lat)) return false;
  return !holes.some((hole) => ringContains(hole, lng, lat));
}

function ringContains(ring: Position[], lng: number, lat: number): boolean {
  if (pointOnRing(ring, lng, lat)) return true;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const current = ring[i];
    const previous = ring[j];
    if (!current || !previous) continue;
    const crosses = current[1] > lat !== previous[1] > lat;
    if (!crosses) continue;
    const x = ((previous[0] - current[0]) * (lat - current[1])) / (previous[1] - current[1]) + current[0];
    if (lng < x) inside = !inside;
  }
  return inside;
}

function pointOnRing(ring: Position[], lng: number, lat: number): boolean {
  for (let i = 0; i < ring.length - 1; i += 1) {
    const start = ring[i];
    const end = ring[i + 1];
    if (start && end && pointOnSegment(start, end, [lng, lat])) return true;
  }
  return false;
}

function polygonPairIntersects(a: Position[][], b: Position[][]): boolean {
  const [aOuter, ...aHoles] = a;
  const [bOuter, ...bHoles] = b;
  if (!aOuter || !bOuter) return false;
  if (ringsCross(aOuter, bOuter)) return true;
  for (const hole of aHoles) if (ringsCross(hole, bOuter)) return true;
  for (const hole of bHoles) if (ringsCross(aOuter, hole)) return true;
  return (
    vertexInside(aOuter, bOuter, bHoles) || vertexInside(bOuter, aOuter, aHoles)
  );
}

function vertexInside(ring: Position[], outer: Position[], holes: Position[][]): boolean {
  return ring.slice(0, -1).some((position) => {
    return ringContains(outer, position[0], position[1]) && !holes.some((hole) => ringContains(hole, position[0], position[1]));
  });
}

function ringsCross(a: Position[], b: Position[]): boolean {
  for (let i = 0; i < a.length - 1; i += 1) {
    const a0 = a[i];
    const a1 = a[i + 1];
    if (!a0 || !a1) continue;
    for (let j = 0; j < b.length - 1; j += 1) {
      const b0 = b[j];
      const b1 = b[j + 1];
      if (b0 && b1 && segmentsIntersect(a0, a1, b0, b1)) return true;
    }
  }
  return false;
}

function segmentsIntersect(a: Position, b: Position, c: Position, d: Position): boolean {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  if (abC !== abD && cdA !== cdB) return true;
  if (abC === 0 && pointOnSegment(a, b, c)) return true;
  if (abD === 0 && pointOnSegment(a, b, d)) return true;
  if (cdA === 0 && pointOnSegment(c, d, a)) return true;
  if (cdB === 0 && pointOnSegment(c, d, b)) return true;
  return false;
}

function orientation(a: Position, b: Position, c: Position): number {
  const value = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(value) < 1e-12) return 0;
  return value > 0 ? 1 : -1;
}

function pointOnSegment(start: Position, end: Position, point: Position): boolean {
  return (
    point[0] <= Math.max(start[0], end[0]) + 1e-12 &&
    point[0] >= Math.min(start[0], end[0]) - 1e-12 &&
    point[1] <= Math.max(start[1], end[1]) + 1e-12 &&
    point[1] >= Math.min(start[1], end[1]) - 1e-12 &&
    orientation(start, end, point) === 0
  );
}

function eachPosition(geometry: AreaGeometry): Position[] {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const positions: Position[] = [];
  for (const polygon of polygons) for (const ring of polygon) positions.push(...ring);
  return positions;
}

function countPositions(geometry: AreaGeometry): number {
  return eachPosition(geometry).length;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
