const PLATFORM_CLIENT_IP_HEADERS = ["x-vercel-forwarded-for"];

/** Address the app host sets from the connection. Visitor forwarding headers are ignored. */
export function platformClientAddress(headers: { get(name: string): string | null }): string {
  for (const name of PLATFORM_CLIENT_IP_HEADERS) {
    const address = firstIp(headers.get(name));
    if (address) return address;
  }
  return "shared";
}

function firstIp(value: string | null): string | null {
  if (!value) return null;
  const candidate = value.split(",")[0]?.trim() ?? "";
  if (!isIp(candidate)) return null;
  return candidate;
}

function isIp(value: string): boolean {
  if (value.length === 0 || value.length > 64) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split(".").every((part) => Number(part) <= 255);
  }
  return value.includes(":") && /^[0-9a-fA-F:]+$/.test(value);
}
