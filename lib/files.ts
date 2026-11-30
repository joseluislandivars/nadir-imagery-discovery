import { kml } from "@tmcw/togeojson";
import { AreaError, validateAndCleanGeometry } from "@/lib/geo";
import type { AreaGeometry, GeoMultiPolygon, GeoPolygon, Position } from "@/lib/types";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FEATURES = 40;

export type ParsedArea = {
  geometry: AreaGeometry;
  name: string | null;
  warning: string | null;
};

export async function parseAreaFile(file: File): Promise<ParsedArea> {
  if (file.size <= 0) throw new AreaError("The file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new AreaError("Files need to be 20 MB or smaller.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".geojson") || name.endsWith(".json")) {
    return fromGeoJSONText(await file.text(), "This GeoJSON file could not be read.");
  }
  if (name.endsWith(".kml")) {
    return fromKmlText(await file.text());
  }
  if (name.endsWith(".kmz") || name.endsWith(".zip")) {
    return fromZip(await file.arrayBuffer(), name.endsWith(".kmz"));
  }
  throw new AreaError("Use a GeoJSON, KML, KMZ, or zipped shapefile.");
}

export function fromGeoJSONText(text: string, errorMessage: string): ParsedArea {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AreaError(errorMessage);
  }
  return polygonsFromUnknown(parsed);
}

export function fromKmlText(text: string): ParsedArea {
  const document = new DOMParser().parseFromString(text, "text/xml");
  if (document.getElementsByTagName("parsererror").length > 0) {
    throw new AreaError("This KML file could not be read.");
  }
  return polygonsFromUnknown(kml(document));
}

export function polygonsFromUnknown(value: unknown): ParsedArea {
  const collected: GeoPolygon["coordinates"][] = [];
  let name: string | null = null;
  let skipped = 0;
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const record = node as {
      type?: string;
      geometry?: unknown;
      features?: unknown[];
      geometries?: unknown[];
      coordinates?: unknown;
      properties?: Record<string, unknown> | null;
    };
    if (record.type === "FeatureCollection" && Array.isArray(record.features)) {
      record.features.forEach(visit);
      return;
    }
    if (record.type === "Feature") {
      name = name ?? featureName(record.properties);
      visit(record.geometry);
      return;
    }
    if (record.type === "GeometryCollection" && Array.isArray(record.geometries)) {
      record.geometries.forEach(visit);
      return;
    }
    if (record.type === "Polygon" && Array.isArray(record.coordinates)) {
      collected.push(record.coordinates as GeoPolygon["coordinates"]);
      return;
    }
    if (record.type === "MultiPolygon" && Array.isArray(record.coordinates)) {
      for (const polygon of record.coordinates) {
        if (Array.isArray(polygon)) collected.push(polygon as GeoPolygon["coordinates"]);
      }
      return;
    }
    if (record.type === "Point" || record.type === "LineString" || record.type === "MultiLineString") {
      skipped += 1;
    }
  };
  visit(value);
  if (collected.length === 0) {
    throw new AreaError(
      skipped > 0
        ? "No polygon was found. Points and lines cannot define a search area."
        : "No polygon was found in this file.",
    );
  }
  let warning: string | null = null;
  let used = collected;
  if (collected.length > MAX_FEATURES) {
    used = collected.slice(0, MAX_FEATURES);
    warning = `Only the first ${MAX_FEATURES} polygons were used.`;
  } else if (skipped > 0) {
    warning = "Points and lines in the file were ignored.";
  }
  const geometry = combinePolygons(used);
  return { geometry: validateAndCleanGeometry(geometry), name, warning };
}

async function fromZip(buffer: ArrayBuffer, forceKml: boolean): Promise<ParsedArea> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buffer).catch(() => {
    throw new AreaError("This archive could not be opened. Shapefiles need to be a zip of the component files.");
  });
  const paths = Object.keys(zip.files).filter((path) => !zip.files[path]?.dir);
  const kmlPath = paths.find((path) => path.toLowerCase().endsWith(".kml"));
  const shpPath = paths.find((path) => path.toLowerCase().endsWith(".shp"));
  if (!forceKml && shpPath) {
    const missing = [".shp", ".dbf", ".shx"].filter(
      (extension) => !paths.some((path) => path.toLowerCase().endsWith(extension)),
    );
    if (missing.length > 0) {
      throw new AreaError(`The shapefile zip is missing ${missing.join(", ")}. Include the .shp, .dbf, .shx, and .prj files.`);
    }
    const shp = (await import("shpjs")).default;
    const geojson = await shp(buffer).catch(() => {
      throw new AreaError("The shapefile could not be read. Export it as WGS84 (EPSG:4326) and zip the component files.");
    });
    const parsed = polygonsFromUnknown(geojson);
    return {
      ...parsed,
      warning: parsed.warning ?? "If the shapefile included a .prj, coordinates were reprojected to longitude and latitude when possible.",
    };
  }
  if (kmlPath) {
    const file = zip.file(kmlPath);
    if (!file) throw new AreaError("The KML inside the archive could not be read.");
    return fromKmlText(await file.async("string"));
  }
  throw new AreaError(
    forceKml
      ? "This KMZ archive does not contain a KML file."
      : "This zip does not contain a shapefile or KML. Include the .shp, .dbf, and .shx files.",
  );
}

function combinePolygons(polygons: GeoPolygon["coordinates"][]): AreaGeometry {
  const valid = polygons.filter((polygon) => Array.isArray(polygon) && polygon.length > 0);
  if (valid.length === 1 && valid[0]) return { type: "Polygon", coordinates: valid[0] };
  return { type: "MultiPolygon", coordinates: valid } satisfies GeoMultiPolygon;
}

function featureName(properties: Record<string, unknown> | null | undefined): string | null {
  if (!properties) return null;
  for (const key of ["name", "Name", "NAME", "title", "id"]) {
    const value = properties[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  }
  return null;
}

export function rectangleBetween(a: Position, b: Position): GeoPolygon {
  const west = Math.min(a[0], b[0]);
  const east = Math.max(a[0], b[0]);
  const south = Math.min(a[1], b[1]);
  const north = Math.max(a[1], b[1]);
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
