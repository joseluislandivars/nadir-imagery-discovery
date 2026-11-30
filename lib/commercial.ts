import { CATALOGS } from "@/lib/catalog";
import { formatCoordinates } from "@/lib/format";
import type { ImageryResult } from "@/lib/types";

const LINKS: Record<string, { href: string; label: string }> = {
  planet: { href: "https://www.planet.com/explorer/", label: "Open Planet Explorer" },
  maxar: { href: "https://discover.maxar.com/", label: "Open Maxar Discover" },
  airbus: { href: "https://oneatlas.airbus.com/", label: "Open Airbus OneAtlas" },
};

export function buildCommercialCards(center: [number, number] | null): ImageryResult[] {
  return CATALOGS.filter((catalog) => !catalog.searchable).map((catalog) => {
    const link = LINKS[catalog.id];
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
      priceKind: "quote",
      priceLabel: "Quote required",
      accessKind: "order",
      accessLabel: "Order from provider",
      licenseName: catalog.licenseSummary,
      licenseUrl: catalog.licenseUrl,
      licenseNote: "The provider sets the license after purchase.",
      footprint: null,
      bbox: null,
      cardImage: null,
      preview: {
        type: "none",
        reason: "This archive was not searched, so there is no scene to preview.",
      },
      previewNote: "No preview. Nadir does not retrieve commercial thumbnails.",
      fullResolutionNote: "A purchase, subscription, or provider account is required. Nadir cannot download this imagery.",
      assets: [],
      externalUrl: link?.href ?? null,
      externalLabel: link?.label ?? "Open provider",
      extras: [
        { label: "Area to take with you", value: where },
        { label: "What was searched", value: "Nothing. This card is only a link." },
      ],
      warnings: [
        "This is not an image Nadir found. Copy the coordinates and search them in the provider's own catalog.",
      ],
      shareAccessNote:
        "A shared link opens this handoff in Nadir. It does not include a scene, a price, or access to the provider. The recipient needs their own account.",
      needsOwnAccount: true,
      catalogLink: true,
      coverageNote: catalog.coverage,
    };
  });
}
