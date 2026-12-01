import { bboxPolygon, geometryBBox, isRectangle, validateAndCleanGeometry } from "@/lib/geo";
import type { AreaGeometry, BBox, BasemapId, Position, ResultSort, SearchMatch, ShareState } from "@/lib/types";

const MAX_SHARE_LENGTH = 6_000;

export function writeShare(state: {
  lat: number;
  lng: number;
  zoom: number;
  geometry: AreaGeometry | null;
  from?: string | null;
  to?: string | null;
  cloud?: number | null;
  access?: "all" | "free" | "paid" | null;
  item?: string | null;
  basemap?: BasemapId | null;
  match?: SearchMatch | null;
  point?: [number, number] | null;
  sort?: "newest" | "oldest" | "sharpest" | "clearest" | null;
}): { path: string; geometrySimplified: boolean } {
  const params = new URLSearchParams();
  params.set("lat", round(state.lat, 5));
  params.set("lng", round(state.lng, 5));
  params.set("z", round(state.zoom, 2));
  let geometrySimplified = false;
  if (state.geometry) {
    if (isRectangle(state.geometry)) {
      const [west, south, east, north] = geometryBBox(state.geometry);
      params.set("bbox", [west, south, east, north].map((value) => round(value, 5)).join(","));
    } else {
      const encoded = encodeGeometry(state.geometry);
      if (encoded.length > MAX_SHARE_LENGTH) {
        const [west, south, east, north] = geometryBBox(state.geometry);
        params.set("bbox", [west, south, east, north].map((value) => round(value, 5)).join(","));
        params.set("simplified", "1");
        geometrySimplified = true;
      } else {
        params.set("poly", encoded);
      }
    }
  }
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.cloud != null) params.set("cloud", String(Math.round(state.cloud)));
  if (state.access && state.access !== "all") params.set("access", state.access);
  if (state.item) params.set("item", state.item);
  if (state.basemap && state.basemap !== "satellite") params.set("base", state.basemap);
  if (state.point) params.set("point", `${round(state.point[1], 5)},${round(state.point[0], 5)}`);
  if (state.match === "polygon") params.set("match", "polygon");
  if (state.sort && state.sort !== "newest") params.set("sort", state.sort);
  return { path: `/?${params.toString()}`, geometrySimplified };
}

export function readShare(search: string): ShareState | null {
  const query = search.includes("?") ? search.slice(search.indexOf("?") + 1) : search.replace(/^\?/, "");
  const params = new URLSearchParams(query);
  const lat = numberIn(params.get("lat"), -90, 90);
  const lng = numberIn(params.get("lng"), -180, 180);
  const zoom = numberIn(params.get("z"), 0, 22);
  if (lat == null || lng == null || zoom == null) return null;
  let geometry: AreaGeometry | null = null;
  let geometrySimplified = params.get("simplified") === "1";
  const bbox = parseBBox(params.get("bbox"));
  const poly = params.get("poly");
  if (poly) {
    try {
      geometry = validateAndCleanGeometry(decodeGeometry(poly));
    } catch {
      geometry = bbox ? bboxPolygon(bbox) : null;
      geometrySimplified = true;
    }
  } else if (bbox) {
    geometry = bboxPolygon(bbox);
  }
  const access = params.get("access");
  const basemap = params.get("base");
  const cloud = numberIn(params.get("cloud"), 0, 100);
  const point = parsePoint(params.get("point"));
  const match: SearchMatch = point ? "point" : params.get("match") === "polygon" || (poly != null && !geometrySimplified) ? "polygon" : "area";
  return {
    lat,
    lng,
    zoom,
    geometry,
    geometrySimplified,
    match,
    point,
    from: dateOrNull(params.get("from")),
    to: dateOrNull(params.get("to")),
    cloud,
    access: access === "free" || access === "paid" || access === "all" ? access : null,
    item: params.get("item"),
    basemap: basemap === "cloudless" || basemap === "streets" || basemap === "satellite" || basemap === "none" ? basemap : null,
    sort: sortParam(params.get("sort")),
  };
}

function encodeGeometry(geometry: AreaGeometry): string {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons
    .map((polygon) => polygon.map((ring) => ring.map((position) => `${round(position[0], 5)},${round(position[1], 5)}`).join(";")).join("!"))
    .join("*");
}

function decodeGeometry(value: string): AreaGeometry {
  const polygons = value.split("*").filter(Boolean).map((polygon) =>
    polygon.split("!").filter(Boolean).map((ring) => {
      const positions = ring.split(";").filter(Boolean).map((pair) => {
        const [lng, lat] = pair.split(",");
        return [Number(lng), Number(lat)] as Position;
      });
      return positions;
    }),
  );
  if (polygons.length === 1 && polygons[0]) return { type: "Polygon", coordinates: polygons[0] };
  return { type: "MultiPolygon", coordinates: polygons };
}

function sortParam(value: string | null): ResultSort | null {
  if (value === "newest" || value === "oldest" || value === "sharpest" || value === "clearest") return value;
  return null;
}

function parsePoint(value: string | null): [number, number] | null {
  if (!value) return null;
  const [latRaw, lngRaw] = value.split(",");
  const lat = numberIn(latRaw ?? null, -90, 90);
  const lng = numberIn(lngRaw ?? null, -180, 180);
  if (lat == null || lng == null) return null;
  return [lng, lat];
}

function parseBBox(value: string | null): BBox | null {
  if (!value) return null;
  const parts = value.split(",").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const [west, south, east, north] = parts;
  if (
    west == null ||
    south == null ||
    east == null ||
    north == null ||
    Math.abs(west) > 180 ||
    Math.abs(east) > 180 ||
    Math.abs(south) > 90 ||
    Math.abs(north) > 90 ||
    east <= west ||
    north <= south
  ) {
    return null;
  }
  return [west, south, east, north];
}

function numberIn(value: string | null, min: number, max: number): number | null {
  if (value == null || value.trim() === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return null;
  return number;
}

function dateOrNull(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

function round(value: number, digits: number): string {
  return value.toFixed(digits);
}
