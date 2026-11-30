import type { BBox, PlaceSuggestion } from "@/lib/types";

export type PhotonFeature = {
  type?: string;
  geometry?: { type?: string; coordinates?: number[] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    state?: string;
    country?: string;
    type?: string;
    extent?: number[];
  };
  features?: PhotonFeature[];
};

export function photonToPlace(feature: PhotonFeature, index = 0): PlaceSuggestion | null {
  const coordinates = feature.geometry?.coordinates;
  if (!coordinates || coordinates.length < 2) return null;
  const lng = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const properties = feature.properties ?? {};
  const label = [properties.housenumber, properties.name].filter(Boolean).join(" ").trim() || "Unnamed place";
  const detail = unique(
    [properties.street, properties.city, properties.state, properties.country].filter(
      (part): part is string => Boolean(part) && part !== properties.name,
    ),
  ).join(", ");
  return {
    id: `${properties.osm_type ?? "x"}:${properties.osm_id ?? index}`,
    label,
    detail: detail || properties.type || "Place",
    lng,
    lat,
    bbox: extentToBBox(properties.extent),
  };
}

export function photonPlaces(payload: PhotonFeature): PlaceSuggestion[] {
  const features = payload.type === "FeatureCollection" ? payload.features ?? [] : [payload];
  return features
    .map((feature, index) => photonToPlace(feature, index))
    .filter((place): place is PlaceSuggestion => place != null);
}

function extentToBBox(extent: number[] | undefined): BBox | null {
  if (!extent || extent.length < 4) return null;
  const [west, north, east, south] = extent.map(Number);
  if (![west, north, east, south].every((value) => Number.isFinite(value))) return null;
  if (west == null || north == null || east == null || south == null) return null;
  if (east <= west || north <= south) return null;
  if (Math.abs(west) > 180 || Math.abs(east) > 180 || Math.abs(south) > 90 || Math.abs(north) > 90) return null;
  return [west, south, east, north];
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
