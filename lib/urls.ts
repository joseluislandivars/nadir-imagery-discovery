const PUBLIC_ASSET_HOSTS = new Set([
  "e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com",
  "sentinel-cogs.s3.us-west-2.amazonaws.com",
  "sentinel-s1-l1c.s3.amazonaws.com",
  "sentinel-s1-l1c.s3.eu-central-1.amazonaws.com",
]);

const PROXY_HOSTS = new Set([
  ...PUBLIC_ASSET_HOSTS,
  "planetarycomputer.microsoft.com",
  "tiles.openaerialmap.org",
  "titiler.hotosm.org",
  "titiler.xyz",
]);

const SIGNED_HOSTS = new Set([
  "landsateuwest.blob.core.windows.net",
  "naipeuwest.blob.core.windows.net",
  "hls2euwest.blob.core.windows.net",
  "elevationeuwest.blob.core.windows.net",
  "sentinel1euwestrtc.blob.core.windows.net",
]);

export function isSafeHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    if (url.hostname === "localhost" || url.hostname.endsWith(".local")) return false;
    return true;
  } catch {
    return false;
  }
}

export function isAllowedPublicAsset(value: string): boolean {
  return hostAllowed(value, PUBLIC_ASSET_HOSTS);
}

export function isAllowedProxyUrl(value: string): boolean {
  return hostAllowed(value, PROXY_HOSTS);
}

export function isAllowedSignedUrl(value: string): boolean {
  return hostAllowed(value, SIGNED_HOSTS);
}

export function resolvePublicHref(href: string | undefined): string | null {
  if (!href) return null;
  if (href.startsWith("s3://")) {
    const rest = href.slice("s3://".length);
    const slash = rest.indexOf("/");
    if (slash <= 0) return null;
    const bucket = rest.slice(0, slash);
    const key = rest.slice(slash + 1);
    if (bucket !== "sentinel-s1-l1c") return null;
    return `https://sentinel-s1-l1c.s3.amazonaws.com/${encodeKey(key)}`;
  }
  if (!isAllowedPublicAsset(href)) return null;
  return href;
}

export function isSafeItemId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}$/.test(id);
}

export function isCatalogId(id: string): boolean {
  return /^[a-z0-9-]{1,40}$/.test(id);
}

export function isSafeAssetName(name: string): boolean {
  return /^[A-Za-z0-9_-]{1,40}$/.test(name);
}

export function isOamTileRoot(root: string): boolean {
  return /^[A-Za-z0-9]{8,64}\/\d{1,3}\/[a-f0-9-]{16,64}$/.test(root);
}

export function parseTileIndex(
  zRaw: string | null,
  xRaw: string | null,
  yRaw: string | null,
): { z: number; x: number; y: number } | null {
  if (!zRaw || !xRaw || !yRaw) return null;
  if (!/^\d{1,2}$/.test(zRaw) || !/^\d{1,8}$/.test(xRaw) || !/^\d{1,8}$/.test(yRaw)) return null;
  const z = Number(zRaw);
  const x = Number(xRaw);
  const y = Number(yRaw);
  if (z < 0 || z > 22) return null;
  const size = 2 ** z;
  if (x >= size || y >= size) return null;
  return { z, x, y };
}

export function safeUpstreamError(error: unknown): string {
  const message = error instanceof Error ? error.message : "The catalog request failed.";
  return message.replace(/https?:\/\/\S+/g, "[url]").replace(/sig=[^&\s]+/gi, "sig=redacted").slice(0, 240);
}

function hostAllowed(value: string, hosts: Set<string>): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    return hosts.has(url.hostname);
  } catch {
    return false;
  }
}

function encodeKey(key: string): string {
  return key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}
