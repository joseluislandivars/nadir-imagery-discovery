import { photonPlaces, type PhotonFeature } from "@/lib/photon";
import { allow, clientKey, fetchJson, jsonError } from "@/lib/server/runtime";

const cache = new Map<string, { at: number; body: unknown }>();

export async function GET(request: Request) {
  if (!allow(`geocode:${clientKey(request)}`, 40, 60_000)) {
    return jsonError("Too many place searches. Wait a moment and try again.", 429);
  }
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const latRaw = url.searchParams.get("lat");
  const lngRaw = url.searchParams.get("lng");
  const lat = latRaw == null || latRaw.trim() === "" ? Number.NaN : Number(latRaw);
  const lng = lngRaw == null || lngRaw.trim() === "" ? Number.NaN : Number(lngRaw);
  const reverse = latRaw != null && lngRaw != null && Number.isFinite(lat) && Number.isFinite(lng);
  if (!reverse && query.length < 2) return Response.json({ places: [] });
  if (reverse && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) {
    return jsonError("Those coordinates are out of range.", 400);
  }
  const key = reverse ? `r:${lat.toFixed(4)},${lng.toFixed(4)}` : `q:${query.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    return Response.json(cached.body, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const endpoint = reverse
      ? `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`
      : `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=en`;
    const payload = await fetchJson<PhotonFeature>(endpoint, { timeoutMs: 8_000 });
    const places = photonPlaces(payload).slice(0, 6);
    const body = { places };
    cache.set(key, { at: Date.now(), body });
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("Place search is unavailable right now. Enter coordinates or move the map.", 502);
  }
}
