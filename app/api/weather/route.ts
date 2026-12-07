import { WEATHER_DOWNLOADS } from "@/lib/era5";
import { AreaError } from "@/lib/geo";
import { era5Accepted } from "@/lib/server/era5";
import { allow, clientKey, jsonError } from "@/lib/server/runtime";
import { nldasConfigured, weatherFile } from "@/lib/server/weather";
import { weatherPoint } from "@/lib/wea";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!WEATHER_DOWNLOADS) return jsonError("That download is not available.", 502);
  const url = new URL(request.url);
  if (!allow(`weather:${clientKey(request)}`, 6, 10 * 60_000)) {
    return jsonError("Too many download links. Wait a moment and try again.", 429);
  }
  if (url.searchParams.get("available") === "1") {
    return Response.json({ nldas: nldasConfigured(), era5: await era5Accepted() });
  }
  const point = weatherPoint(url.searchParams);
  if (!point) return jsonError("The area has invalid coordinates.", 400);
  const { lat, lon } = point;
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
