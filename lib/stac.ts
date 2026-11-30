import { formatAcquired, formatCloudCover, formatResolutionMeters, mediaTypeLabel } from "@/lib/format";
import { bboxPolygon, geometryBBox } from "@/lib/geo";
import type { AreaGeometry, AssetLink, BBox, ImageryResult, PreviewMode } from "@/lib/types";
import { nativeTileZoom } from "@/lib/tiles";
import { isSafeHttpsUrl, isSafeItemId, resolvePublicHref } from "@/lib/urls";

export type StacAsset = {
  href?: string;
  type?: string;
  title?: string;
  roles?: string[];
  "file:size"?: number;
};

export type StacFeature = {
  id: string;
  bbox?: number[];
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown>;
  assets?: Record<string, StacAsset>;
};

export type StacSourceProfile = {
  sourceId: string;
  providerName: string;
  sourceName: string;
  collectionId: string;
  fallbackResolutionMeters: number | null;
  resolutionNote: string | null;
  showTime: boolean;
  cloudApplicable: boolean;
  licenseName: string;
  licenseUrl: string | null;
  licenseNote: string | null;
  coverageNote: string;
  preview: "thumbnail" | "tiles" | "none";
  downloads: "public" | "signed";
  fullResolutionNote: string;
  previewNote: string;
  shareAccessNote: string;
  hostLabel: string;
  extraResolution?: (properties: Record<string, unknown>) => {
    meters: number | null;
    label: string;
    note: string | null;
  } | null;
};

const FULL_ASSETS = ["visual", "image", "vv", "vh", "hh", "hv", "red", "green", "blue", "nir", "nir08"] as const;

const ASSET_TITLES: Record<string, string> = {
  visual: "True color",
  image: "Orthophoto",
  thumbnail: "Browse image",
  red: "Red band",
  green: "Green band",
  blue: "Blue band",
  nir: "Near infrared",
  nir08: "Near infrared",
  vv: "VV polarization",
  vh: "VH polarization",
  hh: "HH polarization",
  hv: "HV polarization",
};

export function stacItemToResult(profile: StacSourceProfile, feature: StacFeature): ImageryResult | null {
  if (!feature.id || !isSafeItemId(feature.id)) return null;
  const properties = feature.properties ?? {};
  const acquired = stringProp(properties, "datetime") ?? stringProp(properties, "start_datetime");
  const resolution = profile.extraResolution?.(properties) ?? null;
  const gsd = resolution?.meters ?? numberProp(properties, "gsd") ?? profile.fallbackResolutionMeters;
  const cloud = numberProp(properties, "eo:cloud_cover");
  const footprint = footprintOf(feature);
  const bbox = bboxOf(feature, footprint);
  const assets = collectAssets(profile, feature);
  const thumb = assets.find((asset) => asset.role === "browse");
  const preview = previewOf(profile, feature, thumb, gsd);
  const hasFull = assets.some((asset) => asset.role === "full");
  return {
    id: `${profile.sourceId}:${feature.id}`,
    sourceId: profile.sourceId,
    providerName: profile.providerName,
    sourceName: profile.sourceName,
    itemId: feature.id,
    title: profile.sourceName,
    acquiredAt: acquired,
    acquiredLabel: formatAcquired(acquired, profile.showTime),
    resolutionMeters: gsd,
    resolutionLabel: resolution?.label ?? formatResolutionMeters(gsd),
    resolutionNote: resolution?.note ?? profile.resolutionNote,
    cloudCover: profile.cloudApplicable ? cloud : null,
    cloudLabel: formatCloudCover(cloud, profile.cloudApplicable),
    priceKind: "free",
    priceLabel: "Free",
    accessKind: hasFull ? "open" : "unavailable",
    accessLabel: hasFull ? "Open download" : "Download not listed",
    licenseName: profile.licenseName,
    licenseUrl: profile.licenseUrl,
    licenseNote: profile.licenseNote,
    footprint,
    bbox,
    cardImage: cardImageOf(profile, feature.id, thumb),
    preview,
    previewNote: preview.type === "none" ? preview.reason : profile.previewNote,
    fullResolutionNote: profile.fullResolutionNote,
    assets,
    externalUrl: externalUrl(profile, feature.id),
    externalLabel: "Open catalog record",
    extras: extrasOf(properties),
    warnings: [],
    shareAccessNote: profile.shareAccessNote,
    needsOwnAccount: false,
    catalogLink: false,
    coverageNote: profile.coverageNote,
  };
}

function collectAssets(profile: StacSourceProfile, feature: StacFeature): AssetLink[] {
  const assets = feature.assets ?? {};
  const links: AssetLink[] = [];
  const thumb = assets.thumbnail;
  if (thumb) links.push(toAsset(profile, feature.id, "thumbnail", thumb, "browse"));
  for (const name of FULL_ASSETS) {
    const asset = assets[name];
    if (!asset) continue;
    if (links.length >= 7) break;
    links.push(toAsset(profile, feature.id, name, asset, "full"));
  }
  return links.filter((link) => link.href || link.downloadPath);
}

function toAsset(
  profile: StacSourceProfile,
  itemId: string,
  name: string,
  asset: StacAsset,
  role: "full" | "browse",
): AssetLink {
  const publicHref = profile.downloads === "public" ? resolvePublicHref(asset.href) : null;
  const signed = profile.downloads === "signed" && typeof asset.href === "string" && asset.href.startsWith("https://");
  const type = mediaTypeLabel(asset.type ?? null);
  const title = ASSET_TITLES[name] ?? asset.title ?? name;
  return {
    id: name,
    title: type ? `${title} · ${type}` : title,
    role,
    mediaType: asset.type ?? null,
    sizeBytes: typeof asset["file:size"] === "number" ? asset["file:size"] : null,
    href: publicHref,
    downloadPath: signed
      ? `/api/imagery/download?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}&asset=${encodeURIComponent(name)}`
      : null,
    hostLabel: profile.hostLabel,
  };
}

function previewOf(
  profile: StacSourceProfile,
  feature: StacFeature,
  thumb: AssetLink | undefined,
  resolutionMeters: number | null,
): PreviewMode {
  const itemId = feature.id;
  const tiles = profile.preview === "tiles" || (profile.sourceId === "sentinel-2" && Boolean(feature.assets?.visual?.href));
  if (tiles) {
    const latitude = ((feature.bbox?.[1] ?? 0) + (feature.bbox?.[3] ?? 0)) / 2;
    const fallback = profile.preview === "tiles" || thumb?.href
      ? `/api/imagery/preview?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}`
      : null;
    return {
      type: "tiles",
      pathTemplate: `/api/imagery/tiles?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}&z={z}&x={x}&y={y}`,
      tileSize: profile.sourceId === "sentinel-2" ? 256 : 512,
      maxZoom: nativeTileZoom(resolutionMeters ?? profile.fallbackResolutionMeters, latitude),
      fallbackPath: fallback,
    };
  }
  if (profile.preview === "thumbnail" && thumb?.href) {
    return {
      type: "image",
      path: `/api/imagery/preview?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}`,
      placement: "bbox",
    };
  }
  return { type: "none", reason: "No preview" };
}

function cardImageOf(profile: StacSourceProfile, itemId: string, thumb: AssetLink | undefined): string | null {
  if (profile.preview === "tiles") {
    return `/api/imagery/preview?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}`;
  }
  return thumb?.href ?? null;
}

function externalUrl(profile: StacSourceProfile, itemId: string): string | null {
  if (profile.downloads === "public") {
    const url = `https://earth-search.aws.element84.com/v1/collections/${profile.collectionId}/items/${encodeURIComponent(itemId)}`;
    return isSafeHttpsUrl(url) ? url : null;
  }
  const url = `https://planetarycomputer.microsoft.com/api/stac/v1/collections/${profile.collectionId}/items/${encodeURIComponent(itemId)}`;
  return isSafeHttpsUrl(url) ? url : null;
}

function footprintOf(feature: StacFeature): AreaGeometry | null {
  const geometry = feature.geometry;
  if (geometry && (geometry.type === "Polygon" || geometry.type === "MultiPolygon") && geometry.coordinates) {
    return geometry as AreaGeometry;
  }
  const bbox = numericBBox(feature.bbox);
  return bbox ? bboxPolygon(bbox) : null;
}

function bboxOf(feature: StacFeature, footprint: AreaGeometry | null): BBox | null {
  return numericBBox(feature.bbox) ?? (footprint ? geometryBBox(footprint) : null);
}

function numericBBox(value: number[] | undefined): BBox | null {
  if (!value || value.length < 4) return null;
  const [west, south, east, north] = value.map(Number);
  if (![west, south, east, north].every((part) => Number.isFinite(part))) return null;
  if (west == null || south == null || east == null || north == null) return null;
  return [west, south, east, north];
}

function extrasOf(properties: Record<string, unknown>): { label: string; value: string }[] {
  const extras: { label: string; value: string }[] = [];
  const platform = stringProp(properties, "platform");
  if (platform) extras.push({ label: "Platform", value: platform });
  const grid = stringProp(properties, "grid:code");
  if (grid) extras.push({ label: "Grid", value: grid });
  const mode = stringProp(properties, "sar:instrument_mode");
  if (mode) extras.push({ label: "Radar mode", value: mode });
  const polarizations = properties["sar:polarizations"];
  if (Array.isArray(polarizations) && polarizations.every((item) => typeof item === "string")) {
    extras.push({ label: "Polarizations", value: polarizations.join(", ") });
  }
  const sun = numberProp(properties, "view:sun_elevation");
  if (sun != null) extras.push({ label: "Sun elevation", value: `${Math.round(sun)}°` });
  return extras.slice(0, 6);
}

function stringProp(properties: Record<string, unknown>, key: string): string | null {
  const value = properties[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function numberProp(properties: Record<string, unknown>, key: string): number | null {
  const value = properties[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function sentinel1Resolution(properties: Record<string, unknown>): {
  meters: number | null;
  label: string;
  note: string | null;
} | null {
  const range = numberProp(properties, "sar:resolution_range");
  const azimuth = numberProp(properties, "sar:resolution_azimuth");
  if (range == null && azimuth == null) return null;
  const meters = Math.min(...[range, azimuth].filter((value): value is number => value != null));
  const label =
    range != null && azimuth != null
      ? `${formatResolutionMeters(range)} range · ${formatResolutionMeters(azimuth)} azimuth`
      : formatResolutionMeters(meters);
  return {
    meters,
    label,
    note: "Radar resolution from the catalog, not the pixel size of the quicklook.",
  };
}
