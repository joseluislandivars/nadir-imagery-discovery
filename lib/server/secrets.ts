import "server-only";

/** Runtime secret. The key is built at call time so a production bundle cannot replace it with a build-time empty value. */
export function readSecret(name: string): string | null {
  const env = globalThis.process?.env;
  if (!env) return null;
  const raw = env[name.split("").join("")];
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value.length > 0 ? value : null;
}
