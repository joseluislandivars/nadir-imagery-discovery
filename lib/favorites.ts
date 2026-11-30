import type { Favorite } from "@/lib/types";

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
