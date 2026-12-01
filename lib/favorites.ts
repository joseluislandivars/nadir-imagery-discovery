import { formatPointLabel } from "@/lib/format";
import { centroid } from "@/lib/geo";
import type { AreaGeometry, Favorite, ImageryResult } from "@/lib/types";

const KEY = "nadir.favorites.v1";
const MAX_FAVORITES = 100;

export function loadFavorites(): Favorite[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isFavorite).slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

export function storeFavorites(favorites: Favorite[]): string | null {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(favorites.slice(0, MAX_FAVORITES)));
  } catch {
    return "This browser blocked saving. Favorites stay on this device only, and its storage may be full.";
  }
  if (favorites.length > MAX_FAVORITES) return "Only the newest 100 favorites are kept in this browser.";
  return null;
}

export function areaFavoriteTitle(label: string | null, geometry: AreaGeometry | null): string {
  const trimmed = label?.trim() ?? "";
  if (trimmed && trimmed !== "Saved area" && trimmed.toLowerCase() !== "area") return trimmed;
  if (geometry) {
    const [lng, lat] = centroid(geometry);
    return formatPointLabel(lat, lng);
  }
  return "Search area";
}

export function sceneFavoriteTitle(result: ImageryResult): string {
  const title = result.title?.trim() ?? "";
  if (title && title !== result.sourceName && title !== "Saved area" && title.toLowerCase() !== "area") return title;
  const when = result.acquiredLabel && result.acquiredLabel !== "Not provided" ? result.acquiredLabel : result.itemId;
  return `${result.sourceName} · ${when}`;
}

export function favoriteHeading(favorite: Favorite): string {
  if (favorite.kind === "imagery" && favorite.result) return sceneFavoriteTitle(favorite.result);
  if (favorite.title === "Saved area" || favorite.title.toLowerCase() === "area") return areaFavoriteTitle(null, favorite.geometry);
  return favorite.title;
}

function isFavorite(value: unknown): value is Favorite {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<Favorite>;
  return (
    typeof record.id === "string" &&
    typeof record.savedAt === "string" &&
    (record.kind === "place" || record.kind === "area" || record.kind === "imagery") &&
    typeof record.title === "string" &&
    Array.isArray(record.center) &&
    record.center.length === 2
  );
}
