import "server-only";

import type { SearchResponse } from "@/lib/types";
import type { StacFeature } from "@/lib/stac";
import { platformClientAddress } from "@/lib/client-address";
import { isAllowedProxyUrl, isAllowedSignedUrl, safeUpstreamError } from "@/lib/urls";

const USER_AGENT = "Nadir/1.0 (satellite imagery discovery)";

type Store = {
  rates: Map<string, number[]>;
  searches: Map<string, { at: number; value: SearchResponse }>;
  items: Map<string, { at: number; feature: StacFeature }>;
  upstream: number;
  waiters: Array<() => void>;
};

const globalStore = globalThis as typeof globalThis & { __nadir?: Store };

function createStore(): Store {
  return {
    rates: new Map(),
    searches: new Map(),
    items: new Map(),
    upstream: 0,
    waiters: [],
  };
}

const store: Store = (globalStore.__nadir ??= createStore());

export function clientKey(request: Request): string {
  return platformClientAddress(request.headers);
}

export function allow(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (store.rates.get(key) ?? []).filter((time) => now - time < windowMs);
  if (hits.length >= limit) {
    store.rates.set(key, hits);
    return false;
  }
  hits.push(now);
  store.rates.set(key, hits);
  if (store.rates.size > 5_000) {
    const oldest = store.rates.keys().next().value;
    if (oldest) store.rates.delete(oldest);
  }
  return true;
}

export function cachedSearch(key: string): SearchResponse | null {
  const hit = store.searches.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > 120_000) {
    store.searches.delete(key);
    return null;
  }
  return hit.value;
}

export function rememberSearch(key: string, value: SearchResponse) {
  store.searches.set(key, { at: Date.now(), value });
  if (store.searches.size > 40) {
    const oldest = [...store.searches.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) store.searches.delete(oldest[0]);
  }
}

export function cachedItem(key: string): StacFeature | null {
  const hit = store.items.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > 30 * 60_000) {
    store.items.delete(key);
    return null;
  }
  return hit.feature;
}

export function rememberItem(key: string, feature: StacFeature) {
  store.items.set(key, { at: Date.now(), feature });
  if (store.items.size > 300) {
    const oldest = [...store.items.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) store.items.delete(oldest[0]);
  }
}

export async function withUpstream<T>(fn: () => Promise<T>): Promise<T> {
  if (store.upstream >= 8) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The catalogs are busy. Try again in a moment.")), 8_000);
      store.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  store.upstream += 1;
  try {
    return await fn();
  } finally {
    store.upstream -= 1;
    store.waiters.shift()?.();
  }
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs, ...rest } = init;
  const timeout = AbortSignal.timeout(timeoutMs ?? 15_000);
  const signal = rest.signal ? AbortSignal.any([rest.signal, timeout]) : timeout;
  const headers = new Headers(rest.headers);
  headers.set("Accept", headers.get("Accept") ?? "application/json");
  headers.set("User-Agent", USER_AGENT);
  const response = await fetch(url, { ...rest, headers, signal, cache: "no-store" });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Upstream ${response.status}: ${text.slice(0, 160)}`);
  }
  return (await response.json()) as T;
}

/** Sign the first asset and reuse its SAS on the rest, so a stack does not ask Planetary Computer once per band. */
export async function signPlanetaryComputerMany(hrefs: string[], signal?: AbortSignal): Promise<string[]> {
  const first = hrefs[0];
  if (!first) return [];
  const signed = await signPlanetaryComputer(first, signal);
  const query = new URL(signed).search;
  return hrefs.map((href, index) => {
    if (index === 0) return signed;
    const url = new URL(href);
    url.search = query;
    if (!isAllowedSignedUrl(url.href)) throw new Error("Planetary Computer did not return an allowed download link.");
    return url.href;
  });
}

export async function signPlanetaryComputer(href: string, signal?: AbortSignal): Promise<string> {
  const endpoint = `https://planetarycomputer.microsoft.com/api/sas/v1/sign?href=${encodeURIComponent(href)}`;
  const signed = await fetchJson<{ href?: string }>(endpoint, { signal, timeoutMs: 12_000 });
  if (!signed.href || !isAllowedSignedUrl(signed.href)) {
    throw new Error("Planetary Computer did not return an allowed download link.");
  }
  return signed.href;
}

async function fetchAllowedImage(url: string, signal: AbortSignal, hops = 0): Promise<Response> {
  if (!isAllowedProxyUrl(url)) {
    throw new Error("That preview host is not allowed.");
  }
  const upstream = await fetch(url, {
    cache: "no-store",
    redirect: "manual",
    signal,
    headers: { "User-Agent": USER_AGENT },
  });
  if (upstream.status >= 300 && upstream.status < 400 && hops < 3) {
    const location = upstream.headers.get("location");
    await upstream.body?.cancel();
    if (!location) return upstream;
    return fetchAllowedImage(new URL(location, url).href, signal, hops + 1);
  }
  return upstream;
}

export async function proxyImage(url: string, maxBytes: number, signal?: AbortSignal): Promise<Response> {
  if (!isAllowedProxyUrl(url)) {
    return Response.json({ error: "That preview host is not allowed." }, { status: 400 });
  }
  try {
    const timeout = AbortSignal.timeout(20_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const upstream = await fetchAllowedImage(url, combined);
    if (!upstream.ok) {
      return Response.json({ error: "The provider did not return a preview." }, { status: 502 });
    }
    const type = upstream.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) {
      return Response.json({ error: "The provider did not return an image." }, { status: 502 });
    }
    const buffer = await upstream.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return Response.json({ error: "The preview is too large to display." }, { status: 502 });
    }
    return new Response(buffer, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return Response.json({ error: safeUpstreamError(error) }, { status: 502 });
  }
}

export function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
