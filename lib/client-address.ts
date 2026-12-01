/**
 * Address the hosting proxy sets from the connection.
 * Visitors cannot override this header. Other forwarded-for headers are ignored.
 * When the proxy sends no address, every such request shares one fallback bucket.
 */
export function platformClientAddress(headers: { get(name: string): string | null }): string {
  return trustedHop(headers.get("x-vercel-forwarded-for")) ?? "direct";
}

function trustedHop(value: string | null): string | null {
  if (!value) return null;
  const parts = value.split(",");
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const address = parts[index]?.trim() ?? "";
    if (isIp(address)) return address;
  }
  return null;
}

function isIp(value: string): boolean {
  if (value.length === 0 || value.length > 64) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split(".").every((part) => Number(part) <= 255);
  }
  return value.includes(":") && /^[0-9a-fA-F:]+$/.test(value);
}
