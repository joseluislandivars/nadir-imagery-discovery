const SINGLE_ADDRESS_HEADERS = ["x-vercel-forwarded-for", "cf-connecting-ip", "fly-client-ip", "true-client-ip", "x-real-ip"];
const VISITOR = /^[a-f0-9]{32}$/;

/**
 * Address the app host sets from the connection.
 * A visitor-supplied list cannot override that address: only its last hop is read.
 * When the host sends no address, a per-visitor token is used instead of one shared bucket.
 */
export function platformClientAddress(headers: { get(name: string): string | null }): string {
  for (const name of SINGLE_ADDRESS_HEADERS) {
    const address = firstIp(headers.get(name));
    if (address) return address;
  }
  const forwarded = lastIp(headers.get("x-forwarded-for"));
  if (forwarded) return forwarded;
  const standard = lastForwardedFor(headers.get("forwarded"));
  if (standard) return standard;
  const visitor = visitorToken(headers);
  if (visitor) return `visitor:${visitor}`;
  return `anon:${anonymousKey(headers)}`;
}

export function visitorToken(headers: { get(name: string): string | null }): string | null {
  const stamped = headers.get("x-nadir-visitor");
  if (stamped && VISITOR.test(stamped)) return stamped;
  const cookie = headers.get("cookie");
  if (!cookie) return null;
  const match = /(?:^|;\s*)nadir_rl=([a-f0-9]{32})(?:;|$)/.exec(cookie);
  return match?.[1] ?? null;
}

function firstIp(value: string | null): string | null {
  if (!value) return null;
  return ipAt(value, 0);
}

function lastIp(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split(",");
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const address = parts[index]?.trim() ?? "";
    if (isIp(address)) return address;
  }
  return null;
}

function ipAt(value: string, index: number): string | null {
  const candidate = value.split(",")[index]?.trim() ?? "";
  return isIp(candidate) ? candidate : null;
}

function lastForwardedFor(value: string | null): string | null {
  if (!value) return null;
  const matches = value.match(/for=(?:"\[([^"]+)\]"|([^;,\s"]+))/gi);
  if (!matches?.length) return null;
  const last = matches[matches.length - 1] ?? "";
  const address = last.replace(/^for=/i, "").replace(/^"/, "").replace(/"$/, "").replace(/^\[/, "").replace(/\]$/, "");
  return isIp(address) ? address : null;
}

function anonymousKey(headers: { get(name: string): string | null }): string {
  const material = `${headers.get("user-agent") ?? ""}\n${headers.get("accept-language") ?? ""}`;
  let hash = 2166136261;
  for (let index = 0; index < material.length; index += 1) {
    hash ^= material.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function isIp(value: string): boolean {
  if (value.length === 0 || value.length > 64) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split(".").every((part) => Number(part) <= 255);
  }
  return value.includes(":") && /^[0-9a-fA-F:]+$/.test(value);
}
