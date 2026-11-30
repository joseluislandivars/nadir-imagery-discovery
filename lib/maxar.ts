import { bboxPolygon, bboxesIntersect, geometryBBox } from "@/lib/geo";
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
  const box = geometryBBox(geometry);
  return events.filter((event) => bboxesIntersect(box, event.bbox) && datesOverlap(event, from, to));
}

export function eventToResult(event: MaxarEvent): ImageryResult {
  const acquired = event.end ?? event.start;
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
      type: "none",
      reason: "The event index does not include one preview image. Open the event catalog to see individual scenes.",
    },
    previewNote: "No preview is available for the event as a whole.",
    fullResolutionNote:
      "This entry is an event made of many scenes. Full-resolution files are linked from the event catalog, under the non-commercial license.",
    assets: [],
    externalUrl: external,
    externalLabel: "Open event catalog",
    extras: [
      { label: "Event start", value: formatAcquired(event.start, true) },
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

function datesOverlap(event: MaxarEvent, from: string, to: string): boolean {
  const start = (event.start ?? event.end ?? "").slice(0, 10);
  const end = (event.end ?? event.start ?? "").slice(0, 10);
  if (!start || !end) return true;
  return start <= to && end >= from;
}
