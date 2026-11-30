import { CATALOGS, type Catalog } from "@/lib/catalog";
import { formatCoordinates } from "@/lib/format";
import type { ImageryResult } from "@/lib/types";

export function buildCommercialCards(center: [number, number] | null): ImageryResult[] {
  return CATALOGS.filter((catalog) => catalog.role !== "search").map((catalog) => handoffCard(catalog, center));
}

function handoffCard(catalog: Catalog, center: [number, number] | null): ImageryResult {
  const quote = catalog.role === "quote";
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
    externalUrl: portalHref(catalog, center),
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

function portalHref(catalog: Catalog, center: [number, number] | null): string | null {
  if (!catalog.portalUrl) return null;
  if (catalog.id === "copernicus-dataspace" && center) {
    const url = new URL(catalog.portalUrl);
    url.searchParams.set("zoom", "11");
    url.searchParams.set("lat", center[1].toFixed(5));
    url.searchParams.set("lng", center[0].toFixed(5));
    return url.toString();
  }
  return catalog.portalUrl;
}
