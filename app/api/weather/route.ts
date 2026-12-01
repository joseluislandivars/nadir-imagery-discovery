import { AreaError } from "@/lib/geo";
import { era5Configured } from "@/lib/server/era5";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { weatherFile } from "@/lib/server/weather";

export const maxDuration = 300;

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("available") === "1") {
    return Response.json({ era5: era5Configured() });
  }
  if (!allow(`weather:${clientKey(request)}`, 6, 10 * 60_000)) {
    return jsonError("Too many download links. Wait a moment and try again.", 429);
  }
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return jsonError("The area has invalid coordinates.", 400);
  }
  try {
    const file = await weatherFile(lat, lon, request.signal);
    if (!/^nadir_weather_-?\d+\.\d+_-?\d+\.\d+_\d{4}\.wea$/.test(file.filename)) {
      return jsonError("That download is not available.", 502);
    }
    return new Response(file.text, {
      headers: {
        "Content-Type": "text/plain; charset=us-ascii",
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return jsonError("That download is not available.", 502);
    }
    const message = error instanceof AreaError ? error.message : "That download is not available.";
    return jsonError(message, 502);
  }
}
