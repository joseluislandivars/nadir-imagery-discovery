/**
 * Refresh data/maxar-events.json from the public Maxar Open Data STAC catalog.
 * Run with: npm run maxar-index
 * The app ships the snapshot so a search does not fan out to dozens of files.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = "https://maxar-opendata.s3.amazonaws.com/events/catalog.json";
const UA = "Nadir/1.0 (maxar open data index refresh)";

async function getJson(url) {
  const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

function eventId(href) {
  const clean = href.replace(/^\.\//, "").replace(/\/collection\.json$/, "");
  if (!/^[A-Za-z0-9._-]+$/.test(clean)) return null;
  return clean;
}

function asIso(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value.replace(" ", "T"));
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: size }, () => worker()));
  return out;
}

const catalog = await getJson(ROOT);
const children = (catalog.links ?? []).filter((link) => link.rel === "child" && typeof link.href === "string");

const events = (
  await pool(children, 8, async (link) => {
    const id = eventId(link.href);
    if (!id) return null;
    const url = new URL(link.href, ROOT).href;
    try {
      const collection = await getJson(url);
      const bbox = collection.extent?.spatial?.bbox?.[0];
      if (!Array.isArray(bbox) || bbox.length < 4) return null;
      const [west, south, east, north] = bbox.map(Number);
      if (![west, south, east, north].every(Number.isFinite)) return null;
      const interval = collection.extent?.temporal?.interval?.[0] ?? [];
      return {
        id,
        title: typeof collection.title === "string" && collection.title.trim() ? collection.title.trim() : id,
        bbox: [west, south, east, north],
        start: asIso(interval[0]),
        end: asIso(interval[1]),
        license: typeof collection.license === "string" ? collection.license : "CC-BY-NC-4.0",
        collectionUrl: url,
      };
    } catch (error) {
      console.warn("skip", id, error instanceof Error ? error.message : error);
      return null;
    }
  })
).filter(Boolean);

events.sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));

const file = path.join(process.cwd(), "data", "maxar-events.json");
await mkdir(path.dirname(file), { recursive: true });
await writeFile(
  file,
  JSON.stringify({ generatedAt: new Date().toISOString(), events }, null, 2) + "\n",
);
console.log(`Wrote ${events.length} events to ${file}`);
