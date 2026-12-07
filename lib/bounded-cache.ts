export type Timed<T> = { at: number; value: T };

/** Drop expired entries and keep the newest keys. */
export function readCached<T>(map: Map<string, Timed<T>>, key: string, now: number, ttl: number): T | undefined {
  const hit = map.get(key);
  if (!hit) return undefined;
  if (now - hit.at >= ttl) {
    map.delete(key);
    return undefined;
  }
  map.delete(key);
  map.set(key, hit);
  return hit.value;
}

export function writeCached<T>(map: Map<string, Timed<T>>, key: string, value: T, now: number, limit: number) {
  map.delete(key);
  map.set(key, { at: now, value });
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}
