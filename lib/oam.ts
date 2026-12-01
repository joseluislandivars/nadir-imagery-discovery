import { canonicalDownloadUrl, downloadPath } from "@/lib/download";
import { formatAcquired, formatResolutionMeters } from "@/lib/format";
import { nativeTileZoom } from "@/lib/tiles";
import { bboxPolygon } from "@/lib/geo";
import type { BBox, ImageryResult } from "@/lib/types";
import { isOamTileRoot, isSafeHttpsUrl, isSafeItemId } from "@/lib/urls";

export type OamRecord = {
  _id?: string;
  title?: string;
  provider?: string;
  uuid?: string;
  acquisition_start?: string;
  gsd?: number;
  bbox?: number[];
  file_size?: number;
  properties?: {
    license?: string;
    thumbnail?: string;
    tms?: string;
    tilejson?: string;
    url?: string;
    sensor?: string;
  };
};

const OAM_S3_HOSTS: Record<string, string> = {
  "oin-hotosm": "oin-hotosm-prod.s3.us-east-1.amazonaws.com",
  "oin-hotosm-prod": "oin-hotosm-prod.s3.us-east-1.amazonaws.com",
  "oin-hotosm-temp": "oin-hotosm-temp.s3.us-east-1.amazonaws.com",
  "hotosm-oam": "hotosm-oam.s3.us-east-1.amazonaws.com",
};

/** The single-record metadata endpoint returns `results` as one object. Search returns an array. */
export function oamRecordFromPayload(payload: unknown): OamRecord | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as { results?: OamRecord | OamRecord[]; uuid?: string };
  if (Array.isArray(body.results)) return body.results[0] ?? null;
  if (body.results && typeof body.results === "object") return body.results;
  if (typeof body.uuid === "string") return body as OamRecord;
  return null;
}

/** Original GeoTIFF. `uuid` is the published file URL; `properties.url` is the same object as s3://. */
export function oamOriginalHref(record: OamRecord): string | null {
  const candidates = [record.uuid, oamS3ToHttps(record.properties?.url)];
  for (const candidate of candidates) {
    const href = canonicalDownloadUrl(candidate);
    if (href) return href;
  }
  return null;
}

function oamS3ToHttps(value: string | undefined): string | null {
  if (!value) return null;
  const match = /^s3:\/\/([a-z0-9.-]+)\/(.+)$/i.exec(value.trim());
  if (!match?.[1] || !match[2]) return null;
  const host = OAM_S3_HOSTS[match[1].toLowerCase()];
  if (!host) return null;
  const key = match[2].split("/").filter(Boolean).map((part) => encodeURIComponent(part)).join("/");
  return key ? `https://${host}/${key}` : null;
}

export function oamToResult(record: OamRecord): ImageryResult | null {
  const bbox = asBBox(record.bbox);
  if (!bbox) return null;
  const acquired = record.acquisition_start ?? null;
  const resolution = resolutionOf(record.gsd);
  const thumbnail = safeUrl(record.properties?.thumbnail);
  const download = oamOriginalHref(record);
  const downloadId = record._id && isSafeItemId(record._id) ? record._id : null;
  const tiles = tileTemplate(record.properties?.tms);
  const itemId = downloadId ?? stableId(record._id || record.uuid || record.title || bbox.join(","));
  const license = record.properties?.license?.trim() || null;
  return {
    id: `aerial:${itemId}`,
    sourceId: "aerial",
    providerName: record.provider?.trim() || "Community contributor",
    sourceName: "OpenAerialMap",
    itemId,
    title: record.title?.trim() || "Aerial upload",
    acquiredAt: acquired,
    acquiredLabel: formatAcquired(acquired, false),
    resolutionMeters: resolution.meters,
    resolutionLabel: resolution.label,
    resolutionNote: resolution.note,
    cloudCover: null,
    cloudLabel: "Not applicable",
    priceKind: "free",
    priceLabel: "Free",
    accessKind: download ? "open" : "unavailable",
    accessLabel: download ? "Open download" : "Download link not published",
    licenseName: license,
    licenseUrl: null,
    licenseNote: license ? "License text is whatever the contributor recorded." : "The contributor did not record a license.",
    footprint: bboxPolygon(bbox),
    bbox,
    cardImage: thumbnail,
    preview: tiles
      ? {
          type: "tiles",
          pathTemplate: `/api/imagery/tiles?source=aerial&root=${encodeURIComponent(tiles.root)}${tiles.ext ? `&ext=${tiles.ext}` : ""}&z={z}&x={x}&y={y}`,
          tileSize: 256,
          maxZoom: nativeTileZoom(resolution.meters, (bbox[1] + bbox[3]) / 2),
          fallbackPath: null,
        }
      : { type: "none", reason: "No preview" },
    previewNote: tiles
      ? "Map tiles published with the upload. They are a preview, not a guarantee that the original file is the same resolution."
      : "No tile preview was published.",
    fullResolutionNote: download
      ? "The original file is hosted by the contributor or their storage, not by Nadir."
      : "No full-resolution file link was published.",
    assets: download && downloadId
      ? [
          {
            id: "original",
            title: "Original image",
            role: "full",
            mediaType: null,
            sizeBytes: typeof record.file_size === "number" ? record.file_size : null,
            href: null,
            downloadPath: downloadPath("aerial", downloadId, "original"),
            hostLabel: hostLabel(download),
          },
        ]
      : [],
    externalUrl: "https://imagery.hotosm.org/",
    externalLabel: "Open OpenAerialMap",
    extras: [
      ...(record.properties?.sensor ? [{ label: "Sensor", value: record.properties.sensor }] : []),
      { label: "Upload title", value: record.title?.trim() || "Not provided" },
    ],
    warnings: [],
    shareAccessNote:
      "This upload is listed from the public OpenAerialMap catalog. The recipient does not need an account to view it. The contributor's license still applies.",
    needsOwnAccount: false,
    catalogLink: false,
    coverageNote: "Community upload. It may cover only a few city blocks.",
  };
}

function resolutionOf(gsd: number | undefined): { meters: number | null; label: string; note: string | null } {
  if (typeof gsd !== "number" || !Number.isFinite(gsd) || gsd <= 0 || gsd > 30) {
    return {
      meters: null,
      label: "Not provided",
      note: typeof gsd === "number" ? `The catalog reported a ground sample distance of ${gsd}, which Nadir did not convert.` : null,
    };
  }
  return {
    meters: gsd,
    label: formatResolutionMeters(gsd),
    note: "Ground sample distance published with the upload.",
  };
}

function tileTemplate(tms: string | undefined): { root: string; ext: string } | null {
  if (!tms) return null;
  const match = tms.match(
    /^https:\/\/tiles\.openaerialmap\.org\/([A-Za-z0-9]{8,64}\/\d{1,3}\/[a-f0-9-]{16,64})\/\{z\}\/\{x\}\/\{y\}(?:\.(png|jpe?g|webp))?$/,
  );
  if (!match?.[1] || !isOamTileRoot(match[1])) return null;
  return { root: match[1], ext: match[2] ?? "" };
}

function asBBox(value: number[] | undefined): BBox | null {
  if (!value || value.length < 4) return null;
  const [west, south, east, north] = value.map(Number);
  if (![west, south, east, north].every((part) => Number.isFinite(part))) return null;
  if (west == null || south == null || east == null || north == null) return null;
  if (east <= west || north <= south) return null;
  return [west, south, east, north];
}

function safeUrl(value: string | undefined): string | null {
  if (!value || !isSafeHttpsUrl(value)) return null;
  return value;
}

function hostLabel(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "Contributor host";
  }
}

function stableId(value: string): string {
  let hash = 2_166_136_261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 1_677_7619);
  }
  return (hash >>> 0).toString(16);
}
