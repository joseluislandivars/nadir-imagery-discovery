import "server-only";

import { env as processEnv } from "node:process";

/** Runtime secret. The key is built at call time so a production bundle cannot replace it with a build-time empty value. */
export function readSecret(name: string): string | null {
  const key = name.split("").join("");
  const raw = processEnv[key] ?? globalThis.process?.env?.[key];
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value.length > 0 ? value : null;
}
