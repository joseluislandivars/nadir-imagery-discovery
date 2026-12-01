import { z } from "zod";
import { AreaError, geometryBBox, validateAndCleanGeometry } from "@/lib/geo";
import { allow, cachedSearch, clientKey, jsonError, rememberSearch } from "@/lib/server/runtime";
import { searchImagery } from "@/lib/server/search";

const schema = z.object({
  geometry: z.object({
    type: z.enum(["Polygon", "MultiPolygon"]),
    coordinates: z.unknown(),
  }),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cloudCoverMax: z.number().min(0).max(100).nullable(),
  sources: z.array(z.string().regex(/^[a-z0-9-]{1,40}$/)).max(12).optional(),
  match: z.enum(["point", "polygon"]).optional(),
  point: z.tuple([z.number().gte(-180).lte(180), z.number().gte(-90).lte(90)]).optional(),
  sort: z.enum(["newest", "oldest", "sharpest", "clearest"]).optional(),
  token: z.string().min(1).max(2000).regex(/^[\w.~+/=:-]+$/).optional(),
  page: z.number().int().min(1).max(500).optional(),
});

export async function POST(request: Request) {
  if (!allow(`search:${clientKey(request)}`, 20, 60_000)) {
    return jsonError("Too many imagery searches. Wait a moment and try again.", 429);
  }
  const text = await request.text();
  if (text.length > 500_000) return jsonError("The area is too detailed to send. Simplify the polygon.", 413);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return jsonError("The search request was not valid JSON.", 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return jsonError("The search needs a polygon, a start date, and an end date.", 400);
  if (parsed.data.from > parsed.data.to) return jsonError("The start date must be before the end date.", 400);
  const span = (Date.parse(`${parsed.data.to}T00:00:00Z`) - Date.parse(`${parsed.data.from}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(span) || span > 3_650) return jsonError("Choose a date range of 10 years or less.", 400);
  if (parsed.data.from < "1980-01-01" || parsed.data.to > "2100-01-01") {
    return jsonError("Those dates are outside the range Nadir can search.", 400);
  }
  if (parsed.data.match === "point" && !parsed.data.point) {
    return jsonError("The search needs a polygon, a start date, and an end date.", 400);
  }
  try {
    const geometry = validateAndCleanGeometry(parsed.data.geometry);
    const requestBody = { ...parsed.data, geometry };
    const key = cacheKey(requestBody);
    const cached = cachedSearch(key);
    if (cached) return Response.json(cached, { headers: { "Cache-Control": "no-store" } });
    const result = await searchImagery(requestBody, request.signal);
    rememberSearch(key, result);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AreaError) return jsonError(error.message, 400);
    return jsonError("The imagery search failed. Try a smaller area.", 502);
  }
}

function cacheKey(body: {
  geometry: { type: string; coordinates: unknown };
  from: string;
  to: string;
  cloudCoverMax: number | null;
  sources?: string[];
  match?: "point" | "polygon";
  point?: [number, number];
  sort?: "newest" | "oldest" | "sharpest" | "clearest";
  token?: string;
  page?: number;
}): string {
  const bbox = geometryBBox(body.geometry as never).map((value) => Math.round(value * 1_000) / 1_000);
  return JSON.stringify({
    bbox,
    geometry: hash(JSON.stringify(body.geometry)),
    from: body.from,
    to: body.to,
    cloud: body.cloudCoverMax,
    sources: [...(body.sources ?? [])].sort(),
    match: body.match ?? "area",
    point: body.point ?? null,
    sort: body.sort ?? "newest",
    token: body.token ?? null,
    page: body.page ?? 1,
  });
}

function hash(value: string): string {
  let h = 2_166_136_261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 1_677_7619);
  }
  return (h >>> 0).toString(16);
}
