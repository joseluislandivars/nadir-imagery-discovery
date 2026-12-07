/** One search must not walk a million SCL pixels on the Node event loop. */
export const SCL_MAX_SIDE = 64;

export function sclSampleSize(windowWidth: number, windowHeight: number): { width: number; height: number } | null {
  if (windowWidth < 1 || windowHeight < 1) return null;
  return {
    width: Math.min(SCL_MAX_SIDE, windowWidth),
    height: Math.min(SCL_MAX_SIDE, windowHeight),
  };
}

/** Sentinel-2 L2A cloud inside a drawn area. SCL 8, 9, and 10 are cloud. SCL 0 is nodata. */

export function sclCloudPercent(values: ArrayLike<number>, inside: ArrayLike<boolean>): number | null {
  let valid = 0;
  let cloudy = 0;
  const limit = Math.min(values.length, inside.length);
  for (let index = 0; index < limit; index += 1) {
    if (!inside[index]) continue;
    const value = values[index];
    if (value == null || !Number.isFinite(value) || value === 0) continue;
    valid += 1;
    if (value === 8 || value === 9 || value === 10) cloudy += 1;
  }
  if (valid === 0) return null;
  return (100 * cloudy) / valid;
}
