import { CATALOGS, type Catalog } from "@/lib/catalog";
import { formatCoordinates } from "@/lib/format";
import { geometryBBox } from "@/lib/geo";
import { copernicusBrowserUrl, earthExplorerUrl, type PortalTarget } from "@/lib/portals";
import type { AreaGeometry, ImageryResult, Position } from "@/lib/types";

const PLANET_EXPLORER = "https://www.planet.com/explorer/";
const PLANET_TYPES: Record<string, string[]> = {
  planet: ["PSScene"],
  skysat: ["SkySatCollect", "SkySatScene"],
};

export type PortalView = {
  center: [number, number] | null;
  zoom?: number | null;
  geometry?: AreaGeometry | null;
  from?: string | null;
  to?: string | null;
};

export function buildCommercialCards(view: PortalView | [number, number] | null): ImageryResult[] {
  const portal = normalizePortalView(view);
  return CATALOGS.filter((catalog) => catalog.role !== "search").map((catalog) => handoffCard(catalog, portal));
}

function handoffCard(catalog: Catalog, view: PortalView): ImageryResult {
  const quote = catalog.role === "quote";
  const center = view.center;
  const where = center ? formatCoordinates(center[1], center[0]) : "No area selected";
  return {
    id: catalog.id,
    sourceId: catalog.id,
    providerName: catalog.providerName,
    sourceName: catalog.sourceName,
    itemId: catalog.id,
    title: catalog.sourceName,
    acquiredAt: null,
    acquiredLabel: "Not provided",
    resolutionMeters: null,
    resolutionLabel: catalog.resolution,
    resolutionNote: "Typical product specification. Nadir did not find a scene, so this is not a measured resolution.",
    cloudCover: null,
    cloudLabel: "Not provided",
    priceKind: quote ? "quote" : "free",
    priceLabel: quote ? "Quote required" : "Free account",
    accessKind: "order",
    accessLabel: quote ? "Order from provider" : "Sign in at the provider",
    licenseName: catalog.licenseSummary,
    licenseUrl: catalog.licenseUrl,
    licenseNote: quote
      ? "The provider sets the license after purchase."
      : "The provider still requires your own free registration. Nadir does not hold that login.",
    footprint: null,
    bbox: null,
    cardImage: null,
    preview: {
      type: "none",
      reason: "This portal was not searched, so there is no scene to preview.",
    },
    previewNote: "No preview. This card is a link, not an image Nadir retrieved.",
    fullResolutionNote: quote
      ? "A purchase, subscription, or provider account is required. Nadir cannot download this imagery."
      : "Download from the provider after you sign in with your own free account. Nadir cannot fetch the file for you.",
    assets: [],
    externalUrl: portalHref(catalog, view),
    externalLabel: catalog.portalLabel ?? "Open provider",
    extras: [
      { label: "Area to take with you", value: where },
      { label: "What was searched", value: "Nothing on this portal. This card is only a link." },
    ],
    warnings: [
      quote
        ? "This is not an image Nadir found, and there is no price. Copy the coordinates and request a quote in the provider's own catalog."
        : "This is not an image Nadir found. The matching public mirror is searched separately. Opening this portal requires your own free account, and a shared link does not include that login.",
    ],
    shareAccessNote: quote
      ? "A shared link opens this handoff in Nadir. It does not include a scene, a price, or access to the provider. The recipient needs their own account."
      : "A shared link opens this portal handoff in Nadir. It does not sign the recipient in. They need their own free account.",
    needsOwnAccount: true,
    catalogLink: true,
    coverageNote: catalog.coverage,
  };
}

function portalHref(catalog: Catalog, view: PortalView): string | null {
  if (catalog.id === "planet" || catalog.id === "skysat") return planetExplorerHref(catalog.id, view);
  if (catalog.id === "copernicus-dataspace") return copernicusBrowserUrl(toPortalTarget(view), "sentinel-2");
  if (catalog.id === "usgs-earthexplorer") return earthExplorerUrl(toPortalTarget(view));
  return catalog.portalUrl;
}

function toPortalTarget(view: PortalView): PortalTarget {
  return {
    center: view.center,
    zoom: view.zoom ?? null,
    bbox: view.geometry ? geometryBBox(view.geometry) : null,
    from: view.from ?? null,
    to: view.to ?? null,
  };
}

function normalizePortalView(view: PortalView | [number, number] | null): PortalView {
  if (!view) return { center: null };
  if (Array.isArray(view)) return { center: view };
  return view;
}

/** Hash segments match Planet Explorer's live parser: key/value pairs after #/. */
function planetExplorerHref(catalogId: string, view: PortalView): string {
  const segments: string[] = [];
  if (view.center) {
    segments.push("center", `${view.center[0].toFixed(3)},${view.center[1].toFixed(3)}`);
  }
  if (view.zoom != null && Number.isFinite(view.zoom)) {
    const zoom = Math.max(0, Math.min(22, Math.round(view.zoom * 100) / 100));
    segments.push("zoom", String(zoom));
  }
  if (view.from && view.to && /^\d{4}-\d{2}-\d{2}$/.test(view.from) && /^\d{4}-\d{2}-\d{2}$/.test(view.to)) {
    segments.push("dates", `${view.from}T00:00:00.000Z..${view.to}T23:59:59.999Z`);
  }
  const wkt = view.geometry ? planetWkt(view.geometry) : null;
  if (wkt) segments.push("geometry", wkt);
  const types = PLANET_TYPES[catalogId];
  if (types) segments.push("types", types.join(","));
  return `${PLANET_EXPLORER}#/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function planetWkt(geometry: AreaGeometry): string | null {
  const full = geometryToWkt(geometry);
  if (!full) return null;
  if (full.length <= 1_500) return full;
  const [west, south, east, north] = geometryBBox(geometry);
  return geometryToWkt({
    type: "Polygon",
    coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
  });
}

function geometryToWkt(geometry: AreaGeometry): string | null {
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates.filter((ring) => ring.length >= 4);
    if (!rings.length) return null;
    return `POLYGON(${rings.map(ringWkt).join(",")})`;
  }
  const polygons = geometry.coordinates.filter((polygon) => polygon[0] && polygon[0].length >= 4);
  if (!polygons.length) return null;
  return `MULTIPOLYGON(${polygons.map((polygon) => `(${polygon.map(ringWkt).join(",")})`).join(",")})`;
}

function ringWkt(ring: Position[]): string {
  const closed = closeRing(ring);
  return `(${closed.map(([lng, lat]) => `${trimCoord(lng)} ${trimCoord(lat)}`).join(",")})`;
}

function closeRing(ring: Position[]): Position[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last || (first[0] === last[0] && first[1] === last[1])) return ring;
  return [...ring, first];
}

function trimCoord(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}
