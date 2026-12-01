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
