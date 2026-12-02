import type { ResultSort } from "@/lib/types";

export const PAGE_SIZE = 12;

export type PageCursor = { token: string | null; page: number | null };

export type StacLink = { rel?: string; href?: string; body?: Record<string, unknown> | null };

/** Cap line already used for a source that returned fewer scenes than the catalog matched. */
export function capNote(shown: number, matched: number): string {
  return `Showing the ${shown.toLocaleString("en-US")} newest of ${matched.toLocaleString("en-US")}.`;
}

export function cloudFilterNote(shown: number, matched: number): string {
  return `${shown.toLocaleString("en-US")} of ${matched.toLocaleString("en-US")} scenes match the cloud filter`;
}

export function isCountNote(message: string | null | undefined): boolean {
  if (!message) return false;
  return message.startsWith("Showing the ") || message.includes("scenes match the cloud filter");
}

/** Once the catalog is exhausted, a short list is what passed the cloud limit, not a newer slice. */
export function sourceCountNote(shown: number, matched: number, cloudLimited: boolean, catalogExhausted: boolean): string {
  if (cloudLimited && catalogExhausted && shown < matched) return cloudFilterNote(shown, matched);
  return capNote(shown, matched);
}

/** Oldest pages the catalog ascending. Every other sort keeps the newest scenes first. */
export function sortDirection(sort: ResultSort | null | undefined): "asc" | "desc" {
  return sort === "oldest" ? "asc" : "desc";
}

export function cursorFromPage(links: StacLink[] | undefined, received: number, matched: number | null, requestedPage: number): PageCursor {
  if (matched != null && received >= matched) return { token: null, page: null };
  const next = links?.find((link) => link.rel === "next");
  const token = tokenOf(next);
  const page = pageOf(next);
  if (token) return { token, page };
  if (page != null && page > requestedPage) return { token: null, page };
  if (next || (received >= PAGE_SIZE && (matched == null || received < matched))) {
    return { token: null, page: requestedPage + 1 };
  }
  return { token: null, page: null };
}

export function pageContinues(cursor: PageCursor, shown: number, matched: number | null): boolean {
  if (cursor.token == null && cursor.page == null) return false;
  return matched == null || shown < matched;
}

function tokenOf(link: StacLink | undefined): string | null {
  const fromBody = typeof link?.body?.token === "string" ? link.body.token : null;
  const fromHref = link?.href ? new URL(link.href, "https://nadir.local").searchParams.get("token") : null;
  const token = fromBody || fromHref;
  if (!token || token.length > 2000 || /[\s\u0000-\u001f]/.test(token)) return null;
  return token;
}

function pageOf(link: StacLink | undefined): number | null {
  const raw = link?.body?.page ?? (link?.href ? new URL(link.href, "https://nadir.local").searchParams.get("page") : null);
  const page = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(page) || page < 2 || page > 500) return null;
  return page;
}
