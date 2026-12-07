import { WEATHER_DOWNLOADS } from "@/lib/era5";
import { jsonError } from "@/lib/server/runtime";

export async function GET() {
  if (!WEATHER_DOWNLOADS) return jsonError("That download is not available.", 502);
  return jsonError("That download is not available.", 502);
}
