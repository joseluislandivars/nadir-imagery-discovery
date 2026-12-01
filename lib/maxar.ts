import { bboxPolygon, geometriesIntersect } from "@/lib/geo";
import { formatAcquired } from "@/lib/format";
import type { AreaGeometry, BBox, ImageryResult } from "@/lib/types";

export type MaxarEvent = {
  id: string;
  title: string;
  bbox: BBox;
  start: string | null;
  end: string | null;
  license: string;
  collectionUrl: string;
};

export function eventsOverlapping(
  events: MaxarEvent[],
  geometry: AreaGeometry,
  from: string,
  to: string,
): MaxarEvent[] {
  return events.filter((event) => geometriesIntersect(geometry, bboxPolygon(event.bbox)) && datesOverlap(event, from, to));
}

export function eventToResult(event: MaxarEvent): ImageryResult {
  const acquired = event.end ?? event.start;
  const eventStart = mappedEventStart(event);
  const external = `https://radiantearth.github.io/stac-browser/#/external/${encodeURIComponent(event.collectionUrl)}`;
  return {
    id: `maxar-open:${event.id}`,
    sourceId: "maxar-open",
    providerName: "Maxar",
    sourceName: "Maxar Open Data",
    itemId: event.id,
    title: event.title,
    acquiredAt: acquired,
    acquiredLabel: formatAcquired(acquired, false),
    resolutionMeters: null,
    resolutionLabel: "About 0.30–0.50 m",
    resolutionNote:
      "Typical of the WorldView and GeoEye scenes in this program. The event index does not publish one measured resolution.",
    cloudCover: null,
    cloudLabel: "Not provided",
    priceKind: "free",
    priceLabel: "Free",
    accessKind: "restricted",
    accessLabel: "Free with restrictions",
    licenseName: "CC BY-NC 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
    licenseNote: "Non-commercial use, with attribution. This is not a commercial Maxar license.",
    footprint: bboxPolygon(event.bbox),
    bbox: event.bbox,
    cardImage: null,
    preview: {
      type: "tiles",
      pathTemplate: `/api/imagery/tiles?source=maxar-open&item=${encodeURIComponent(event.id)}&z={z}&x={x}&y={y}`,
      tileSize: 256,
      maxZoom: 18,
      fallbackPath: `/api/imagery/preview?source=maxar-open&item=${encodeURIComponent(event.id)}`,
    },
    previewNote: "No preview is available for the event as a whole.",
    fullResolutionNote:
      "This entry is an event made of many scenes. Full-resolution files are linked from the event catalog, under the non-commercial license.",
    assets: [],
    externalUrl: external,
    externalLabel: "Open event catalog",
    extras: [
      { label: "Event start", value: formatAcquired(eventStart, eventStart === event.start) },
      { label: "Event end", value: formatAcquired(event.end, true) },
      { label: "Match", value: "The event extent intersects your area. Individual scenes may cover only part of it." },
    ],
    warnings: [
      "Non-commercial license (CC BY-NC 4.0).",
      "Nadir did not list every scene in the event.",
    ],
    shareAccessNote:
      "The recipient can open this event in Nadir without a Maxar account. Downloading scenes still means accepting Maxar's non-commercial terms. This does not include commercial Maxar imagery.",
    needsOwnAccount: false,
    catalogLink: false,
    coverageNote: "Disaster-response activation. Not a continuous archive.",
  };
}

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/** Catalog extent start is often a pre-event baseline. Prefer the month named on the event when that start is much earlier. */
export function mappedEventStart(event: Pick<MaxarEvent, "id" | "title" | "start">): string | null {
  const named = namedMonth(event.id) ?? namedMonth(event.title);
  if (!named) return event.start;
  if (!event.start) return `${named}-01`;
  const startDay = event.start.slice(0, 10);
  if (startDay.slice(0, 7) === named) return event.start;
  const namedTime = Date.parse(`${named}-01T00:00:00Z`);
  const startTime = Date.parse(`${startDay}T00:00:00Z`);
  if (!Number.isFinite(namedTime) || !Number.isFinite(startTime)) return event.start;
  if ((namedTime - startTime) / 86_400_000 > 45) return `${named}-01`;
  return event.start;
}

function namedMonth(value: string): string | null {
  const match = value.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[- ]((?:19|20)\d{2})\b/i);
  if (!match?.[1] || !match[2]) return null;
  const month = MONTHS[match[1].slice(0, 3).toLowerCase()];
  return month ? `${match[2]}-${month}` : null;
}

function datesOverlap(event: MaxarEvent, from: string, to: string): boolean {
  const start = (event.start ?? event.end ?? "").slice(0, 10);
  const end = (event.end ?? event.start ?? "").slice(0, 10);
  if (!start || !end) return true;
  return start <= to && end >= from;
}
