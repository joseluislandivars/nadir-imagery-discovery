export class DownloadError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "DownloadError";
    this.status = status;
  }
}

/** Hosts Nadir is allowed to stream a scene file from. No other host, redirect, or address. */
const DOWNLOAD_HOSTS = new Set([
  "e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com",
  "sentinel-cogs.s3.us-west-2.amazonaws.com",
  "sentinel-s1-l1c.s3.amazonaws.com",
  "sentinel-s1-l1c.s3.eu-central-1.amazonaws.com",
  "landsateuwest.blob.core.windows.net",
  "naipeuwest.blob.core.windows.net",
  "hls2euwest.blob.core.windows.net",
  "elevationeuwest.blob.core.windows.net",
  "sentinel1euwestrtc.blob.core.windows.net",
  "oin-hotosm.s3.amazonaws.com",
  "oin-hotosm.s3.us-east-1.amazonaws.com",
  "oin-hotosm-prod.s3.amazonaws.com",
  "oin-hotosm-prod.s3.us-east-1.amazonaws.com",
  "oin-hotosm-temp.s3.amazonaws.com",
  "oin-hotosm-temp.s3.us-east-1.amazonaws.com",
  "hotosm-oam.s3.amazonaws.com",
  "hotosm-oam.s3.us-east-1.amazonaws.com",
  "maxar-opendata.s3.amazonaws.com",
]);

const USER_AGENT = "Nadir/1.0 (satellite imagery discovery)";

export function isAllowedDownloadUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (isIpAddress(host)) return false;
    return DOWNLOAD_HOSTS.has(host);
  } catch {
    return false;
  }
}

/** Accept an http URL only when the host is already on the download allowlist, and upgrade it to https. */
export function canonicalDownloadUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!DOWNLOAD_HOSTS.has(host)) return null;
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") return null;
    return isAllowedDownloadUrl(url.href) ? url.href : null;
  } catch {
    return null;
  }
}

export function downloadPath(sourceId: string, itemId: string, assetId: string): string {
  const params = new URLSearchParams({ source: sourceId, item: itemId, asset: assetId });
  return `/api/download?${params.toString()}`;
}

export function attachmentFilename(itemId: string, href: string, contentType: string | null): string {
  const stem = itemId.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "scene";
  return `${stem}.${fileExtension(href, contentType)}`;
}

export function contentDisposition(filename: string): string {
  const safe = filename.replace(/["\\\r\n]/g, "_");
  return `attachment; filename="${safe}"`;
}

export function safeRangeHeader(value: string | null): string | null {
  if (!value || value.length > 64) return null;
  if (!/^bytes=\d*-\d*$/.test(value) || value === "bytes=-") return null;
  return value;
}

export function contentLengthHeader(headers: Headers): number | null {
  const length = headers.get("content-length");
  if (length && /^\d+$/.test(length)) return Number(length);
  const range = headers.get("content-range");
  const match = range ? /^bytes \d+-\d+\/(\d+)$/.exec(range) : null;
  return match ? Number(match[1]) : null;
}

/** Length of an allowlisted file without reading its body. */
export async function probeContentLength(url: string, signal?: AbortSignal): Promise<number | null> {
  const head = await openAllowedDownload(url, null, signal, 0, "HEAD");
  const headLength = contentLengthHeader(head.headers);
  await head.body?.cancel();
  if ((head.status === 200 || head.status === 204) && headLength != null) return headLength;
  const ranged = await openAllowedDownload(url, "bytes=0-0", signal);
  const rangedLength = contentLengthHeader(ranged.headers);
  await ranged.body?.cancel();
  if ((ranged.status === 200 || ranged.status === 206) && rangedLength != null) return rangedLength;
  return null;
}

export async function openAllowedDownload(
  url: string,
  range: string | null,
  signal?: AbortSignal,
  hops = 0,
  method: "GET" | "HEAD" = "GET",
): Promise<Response> {
  if (!isAllowedDownloadUrl(url)) throw new DownloadError("That download host is not allowed.");
  const headers = new Headers({ "User-Agent": USER_AGENT });
  if (range) headers.set("Range", range);
  const upstream = await fetch(url, {
    method,
    redirect: "manual",
    headers,
    signal,
    cache: "no-store",
  });
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get("location");
    await upstream.body?.cancel();
    if (!location || hops >= 3) throw new DownloadError("That download redirect is not allowed.");
    const next = new URL(location, url).href;
    if (!isAllowedDownloadUrl(next)) throw new DownloadError("That download redirect is not allowed.");
    return openAllowedDownload(next, range, signal, hops + 1, method);
  }
  return upstream;
}

export function downloadResponse(upstream: Response, filename: string): Response {
  if (upstream.status !== 200 && upstream.status !== 206) {
    void upstream.body?.cancel();
    return Response.json(
      { error: "The provider did not return the file." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  const headers = new Headers();
  headers.set("Content-Disposition", contentDisposition(filename));
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  const type = upstream.headers.get("content-type") ?? "";
  headers.set(
    "Content-Type",
    type && !/text\/html|application\/json|text\/plain/i.test(type) ? (type.split(";")[0]?.trim() || "application/octet-stream") : "application/octet-stream",
  );
  const length = upstream.headers.get("content-length");
  if (length && /^\d+$/.test(length)) headers.set("Content-Length", length);
  if (upstream.status === 206) {
    const contentRange = upstream.headers.get("content-range");
    if (contentRange && /^bytes \d+-\d+\/(\d+|\*)$/.test(contentRange)) headers.set("Content-Range", contentRange);
  }
  if (upstream.headers.get("accept-ranges") === "bytes") headers.set("Accept-Ranges", "bytes");
  return new Response(upstream.body, { status: upstream.status, headers });
}

function fileExtension(href: string, contentType: string | null): string {
  try {
    const path = new URL(href).pathname.toLowerCase();
    const match = path.match(/\.([a-z0-9]{2,5})$/);
    const ext = match?.[1];
    if (ext === "tiff") return "tif";
    if (ext === "jpeg") return "jpg";
    if (ext && ["tif", "jpg", "png", "jp2", "zip"].includes(ext)) return ext;
  } catch {
    // The provider URL can still supply a type below.
  }
  const type = (contentType ?? "").toLowerCase();
  if (type.includes("jp2") || type.includes("jpeg2000")) return "jp2";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  if (type.includes("png")) return "png";
  if (type.includes("zip")) return "zip";
  return "tif";
}

function isIpAddress(host: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(":");
}
