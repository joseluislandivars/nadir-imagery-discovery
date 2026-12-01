import { downloadPath } from "@/lib/download";
import { formatAcquired, formatAreaKm2, formatCloudCover, formatResolutionMeters, mediaTypeLabel } from "@/lib/format";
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
  "eo:bands"?: StacBand[];
};

type StacBand = { name?: string; common_name?: string; description?: string };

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
  /** Extra STAC collections searched with collectionId. */
  collectionIds?: string[];
  /** Leave the search date range off. The item date is the product date. */
  skipDatetime?: boolean;
  /** STAC asset key used as the one full-resolution download. */
  fullAsset?: string;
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
  b04: "Red band",
  data: "Elevation",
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
    extras: sceneRows(feature, properties),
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
  const name =
    profile.fullAsset && assets[profile.fullAsset]
      ? profile.fullAsset
      : FULL_ASSETS.find((candidate) => assets[candidate]);
  const full = name ? assets[name] : undefined;
  if (name && full) links.push(toAsset(profile, feature.id, name, full, "full"));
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
  const id = name.toLowerCase();
  const title = ASSET_TITLES[name] ?? ASSET_TITLES[id] ?? asset.title ?? name;
  const downloadable = role === "full" && (publicHref != null || signed);
  return {
    id,
    title: type ? `${title} · ${type}` : title,
    role,
    mediaType: asset.type ?? null,
    sizeBytes: typeof asset["file:size"] === "number" ? asset["file:size"] : null,
    href: publicHref,
    downloadPath: downloadable ? downloadPath(profile.sourceId, itemId, id) : null,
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
    const hls = profile.sourceId === "hls";
    const fallback = hls
      ? null
      : profile.preview === "tiles" || thumb?.href
        ? `/api/imagery/preview?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}`
        : null;
    return {
      type: "tiles",
      pathTemplate: `/api/imagery/tiles?source=${encodeURIComponent(profile.sourceId)}&item=${encodeURIComponent(itemId)}&z={z}&x={x}&y={y}${hls ? "&flat=1" : ""}`,
      tileSize: 256,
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

export function planetaryCollection(profile: StacSourceProfile, itemId: string): string {
  if (itemId.startsWith("HLS.L30.")) return "hls2-l30";
  if (itemId.startsWith("HLS.S30.")) return "hls2-s30";
  return profile.collectionId;
}

function externalUrl(profile: StacSourceProfile, itemId: string): string | null {
  if (profile.downloads === "public") {
    const url = `https://earth-search.aws.element84.com/v1/collections/${profile.collectionId}/items/${encodeURIComponent(itemId)}`;
    return isSafeHttpsUrl(url) ? url : null;
  }
  const collection = planetaryCollection(profile, itemId);
  const url = `https://planetarycomputer.microsoft.com/api/stac/v1/collections/${collection}/items/${encodeURIComponent(itemId)}`;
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

function sceneRows(feature: StacFeature, properties: Record<string, unknown>): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const push = (label: string, value: string | null) => {
    if (value) rows.push({ label, value });
  };
  push("Bands", bandList(properties, feature.assets));
  push("State", stateName(stringProp(properties, "naip:state")));
  push("Tile ID", naipTileLabel(feature.id));
  push("Center", centroidLabel(properties["proj:centroid"]));
  push("Size on the ground", groundSizeLabel(properties));
  push("Image size", imageSizeLabel(properties["proj:shape"]));
  push("Projection", projectionLabel(properties));
  push("File type", fileTypeLabel(feature.assets));
  push("Producer", producerLabel(properties.providers));
  const platform = stringProp(properties, "platform");
  if (platform) rows.push({ label: "Platform", value: platform });
  const grid = stringProp(properties, "grid:code");
  if (grid) rows.push({ label: "Grid", value: grid });
  const mode = stringProp(properties, "sar:instrument_mode");
  if (mode) rows.push({ label: "Radar mode", value: mode });
  const polarizations = properties["sar:polarizations"];
  if (Array.isArray(polarizations) && polarizations.every((item) => typeof item === "string") && polarizations.length > 0) {
    rows.push({ label: "Polarizations", value: polarizations.join(", ") });
  }
  const sun = numberProp(properties, "view:sun_elevation");
  if (sun != null) rows.push({ label: "Sun elevation", value: `${Math.round(sun)}°` });
  return rows;
}

const BAND_NAMES: Record<string, string> = {
  red: "Red",
  green: "Green",
  blue: "Blue",
  nir: "Near-infrared",
  nir08: "Near-infrared",
  nir09: "Near-infrared",
  swir16: "Shortwave infrared 1",
  swir22: "Shortwave infrared 2",
  coastal: "Coastal aerosol",
  rededge: "Red edge",
  pan: "Panchromatic",
  cirrus: "Cirrus",
  yellow: "Yellow",
  lwir: "Thermal infrared",
  lwir11: "Thermal infrared 1",
  lwir12: "Thermal infrared 2",
};

function bandList(properties: Record<string, unknown>, assets: Record<string, StacAsset> | undefined): string | null {
  const bands = [...bandsOf(properties["eo:bands"])];
  for (const asset of Object.values(assets ?? {})) bands.push(...bandsOf(asset["eo:bands"]));
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const band of bands) {
    const key = (band.common_name ?? band.name ?? "").toLowerCase();
    const label = BAND_NAMES[key] ?? titleBand(band.name ?? band.common_name ?? "");
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  return labels.length > 0 ? labels.join(", ") : null;
}

function bandsOf(value: unknown): StacBand[] {
  if (!Array.isArray(value)) return [];
  return value.filter((band): band is StacBand => Boolean(band) && typeof band === "object");
}

function titleBand(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) return "";
  return cleaned.replace(/[_-]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

const STATE_NAMES: Record<string, string> = {
  al: "Alabama", ak: "Alaska", az: "Arizona", ar: "Arkansas", ca: "California", co: "Colorado", ct: "Connecticut",
  de: "Delaware", dc: "District of Columbia", fl: "Florida", ga: "Georgia", hi: "Hawaii", id: "Idaho", il: "Illinois",
  in: "Indiana", ia: "Iowa", ks: "Kansas", ky: "Kentucky", la: "Louisiana", me: "Maine", md: "Maryland", ma: "Massachusetts",
  mi: "Michigan", mn: "Minnesota", ms: "Mississippi", mo: "Missouri", mt: "Montana", ne: "Nebraska", nv: "Nevada",
  nh: "New Hampshire", nj: "New Jersey", nm: "New Mexico", ny: "New York", nc: "North Carolina", nd: "North Dakota",
  oh: "Ohio", ok: "Oklahoma", or: "Oregon", pa: "Pennsylvania", ri: "Rhode Island", sc: "South Carolina", sd: "South Dakota",
  tn: "Tennessee", tx: "Texas", ut: "Utah", vt: "Vermont", va: "Virginia", wa: "Washington", wv: "West Virginia",
  wi: "Wisconsin", wy: "Wyoming", pr: "Puerto Rico", vi: "U.S. Virgin Islands",
};

function stateName(code: string | null): string | null {
  if (!code) return null;
  return STATE_NAMES[code.toLowerCase()] ?? code.toUpperCase();
}

function naipTileLabel(itemId: string): string | null {
  const match = itemId.match(/^[a-z]{2}_[a-z]_(\d{5,8})_([nsew]{2})_/i);
  if (!match?.[1] || !match[2]) return null;
  return `${match[1]}, ${match[2].toUpperCase()} quarter`;
}

function centroidLabel(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { lat?: unknown; lon?: unknown };
  const lat = typeof record.lat === "number" ? record.lat : null;
  const lon = typeof record.lon === "number" ? record.lon : null;
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

function groundSizeLabel(properties: Record<string, unknown>): string | null {
  const box = properties["proj:bbox"];
  if (!Array.isArray(box) || box.length < 4 || !box.every((part) => typeof part === "number" && Number.isFinite(part))) return null;
  const [minX, minY, maxX, maxY] = box as number[];
  const spanX = Math.abs((maxX ?? 0) - (minX ?? 0));
  const spanY = Math.abs((maxY ?? 0) - (minY ?? 0));
  if (spanX === 0 || spanY === 0) return null;
  const epsg = epsgNumber(properties);
  const geographic = epsg === 4326 || (epsg == null && spanX <= 360 && spanY <= 180);
  const lat = geographic ? ((minY ?? 0) + (maxY ?? 0)) / 2 : 0;
  const widthKm = geographic ? spanX * 111.32 * Math.cos((lat * Math.PI) / 180) : spanX / 1000;
  const heightKm = geographic ? spanY * 110.574 : spanY / 1000;
  if (!Number.isFinite(widthKm) || !Number.isFinite(heightKm) || widthKm <= 0 || heightKm <= 0) return null;
  return `${formatKm(widthKm)} km × ${formatKm(heightKm)} km (${formatAreaKm2(widthKm * heightKm)})`;
}

function formatKm(km: number): string {
  if (km >= 100) return Math.round(km).toLocaleString("en-US");
  if (km >= 10) return (Math.round(km * 10) / 10).toFixed(1);
  return (Math.round(km * 100) / 100).toFixed(2);
}

function imageSizeLabel(value: unknown): string | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [height, width] = value;
  if (typeof height !== "number" || typeof width !== "number" || height <= 0 || width <= 0) return null;
  return `${Math.round(width).toLocaleString("en-US")} × ${Math.round(height).toLocaleString("en-US")}`;
}

function projectionLabel(properties: Record<string, unknown>): string | null {
  const numeric = epsgNumber(properties);
  if (numeric == null) return null;
  const code = `EPSG:${numeric}`;
  const named = namedProjection(numeric);
  return named ? `${named} (${code})` : code;
}

function epsgNumber(properties: Record<string, unknown>): number | null {
  const direct = numberProp(properties, "proj:epsg");
  if (direct != null) return direct;
  const code = stringProp(properties, "proj:code");
  const match = code?.match(/^EPSG:(\d+)$/i);
  return match?.[1] ? Number(match[1]) : null;
}

function namedProjection(epsg: number): string | null {
  if (epsg >= 26901 && epsg <= 26960) return `NAD83 / UTM zone ${epsg - 26900}N`;
  if (epsg >= 32601 && epsg <= 32660) return `WGS 84 / UTM zone ${epsg - 32600}N`;
  if (epsg >= 32701 && epsg <= 32760) return `WGS 84 / UTM zone ${epsg - 32700}S`;
  if (epsg === 4326) return "WGS 84";
  if (epsg === 3857) return "WGS 84 / Pseudo-Mercator";
  if (epsg === 5070) return "NAD83 / Conus Albers";
  return null;
}

function fileTypeLabel(assets: Record<string, StacAsset> | undefined): string | null {
  if (!assets) return null;
  const preferred = ["image", "visual", "vv", "vh", "red"];
  for (const name of preferred) {
    const label = readableFileType(assets[name]?.type);
    if (label) return label;
  }
  for (const [name, asset] of Object.entries(assets)) {
    if (name === "thumbnail") continue;
    const label = readableFileType(asset.type);
    if (label) return label;
  }
  return null;
}

function readableFileType(type: string | undefined): string | null {
  if (!type) return null;
  const lower = type.toLowerCase();
  if (lower.includes("cloud-optimized")) return "Cloud-optimized GeoTIFF";
  if (lower.includes("tiff") || lower.includes("geotiff")) return "GeoTIFF";
  if (lower.includes("jp2") || lower.includes("jpeg2000")) return "JPEG 2000";
  if (lower.includes("jpeg") || lower.includes("jpg")) return "JPEG";
  if (lower.includes("png")) return "PNG";
  return null;
}

function producerLabel(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const names: string[] = [];
  for (const provider of value) {
    if (!provider || typeof provider !== "object") continue;
    const record = provider as { name?: unknown; roles?: unknown };
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const roles = Array.isArray(record.roles) ? record.roles.filter((role): role is string => typeof role === "string") : [];
    if (name && roles.includes("producer") && !names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names.join(", ") : null;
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
