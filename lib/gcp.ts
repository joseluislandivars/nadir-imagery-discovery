export type Gcp = { i: number; j: number; x: number; y: number };

/** x = a + b*i + c*j, y = d + e*i + f*j */
export type PixelAffine = { a: number; b: number; c: number; d: number; e: number; f: number };

/** Least-squares fit from pixel coordinates to a projected CRS. */
export function fitAffine(points: readonly Gcp[]): PixelAffine | null {
  if (points.length < 3) return null;
  const x = solve(points.map((point) => [1, point.i, point.j]), points.map((point) => point.x));
  const y = solve(points.map((point) => [1, point.i, point.j]), points.map((point) => point.y));
  if (!x || !y) return null;
  return { a: x[0]!, b: x[1]!, c: x[2]!, d: y[0]!, e: y[1]!, f: y[2]! };
}

export function invertAffine(affine: PixelAffine, x: number, y: number): { i: number; j: number } | null {
  const det = affine.b * affine.f - affine.c * affine.e;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const dx = x - affine.a;
  const dy = y - affine.d;
  return { i: (dx * affine.f - dy * affine.c) / det, j: (affine.b * dy - affine.e * dx) / det };
}

export function utmEpsg(lng: number, lat: number): number {
  const zone = Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));
  return (lat < 0 ? 32700 : 32600) + zone;
}

/** Output grid for a lon/lat box at a fixed ground sample, capped on each side. */
export function projectedGrid(
  corners: readonly { x: number; y: number }[],
  meters: number,
  maxEdge: number,
): { originX: number; originY: number; pixel: number; width: number; height: number } | null {
  if (corners.length < 1 || meters <= 0) return null;
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const west = Math.min(...xs);
  const east = Math.max(...xs);
  const south = Math.min(...ys);
  const north = Math.max(...ys);
  const width = Math.ceil((east - west) / meters);
  const height = Math.ceil((north - south) / meters);
  if (width < 2 || height < 2 || width > maxEdge || height > maxEdge) return null;
  return { originX: west, originY: north, pixel: meters, width, height };
}

export function bilinear(samples: ArrayLike<number>, width: number, height: number, i: number, j: number, nodata: number): number {
  if (i < 0 || j < 0 || i > width - 1 || j > height - 1) return nodata;
  const x0 = Math.floor(i);
  const y0 = Math.floor(j);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const dx = i - x0;
  const dy = j - y0;
  const v00 = samples[y0 * width + x0] ?? nodata;
  const v10 = samples[y0 * width + x1] ?? nodata;
  const v01 = samples[y1 * width + x0] ?? nodata;
  const v11 = samples[y1 * width + x1] ?? nodata;
  if (![v00, v10, v01, v11].every((value) => Number.isFinite(value) && value !== nodata)) return nodata;
  return v00 * (1 - dx) * (1 - dy) + v10 * dx * (1 - dy) + v01 * (1 - dx) * dy + v11 * dx * dy;
}

function solve(rows: number[][], target: number[]): [number, number, number] | null {
  const normal = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const right = [0, 0, 0];
  for (let row = 0; row < rows.length; row += 1) {
    const sample = rows[row] ?? [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
      right[i] = (right[i] ?? 0) + (sample[i] ?? 0) * (target[row] ?? 0);
      for (let j = 0; j < 3; j += 1) {
        const line = normal[i] ?? [0, 0, 0];
        line[j] = (line[j] ?? 0) + (sample[i] ?? 0) * (sample[j] ?? 0);
        normal[i] = line;
      }
    }
  }
  return gaussian(normal, right);
}

function gaussian(matrix: number[][], right: number[]): [number, number, number] | null {
  const a = matrix.map((row, index) => [...row, right[index] ?? 0]);
  for (let col = 0; col < 3; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < 3; row += 1) if (Math.abs(a[row]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = row;
    const swap = a[col];
    a[col] = a[pivot] ?? [];
    a[pivot] = swap ?? [];
    const scale = a[col]?.[col] ?? 0;
    if (Math.abs(scale) < 1e-12) return null;
    for (let row = col + 1; row < 3; row += 1) {
      const factor = (a[row]?.[col] ?? 0) / scale;
      for (let k = col; k < 4; k += 1) {
        const line = a[row] ?? [];
        line[k] = (line[k] ?? 0) - factor * (a[col]?.[k] ?? 0);
        a[row] = line;
      }
    }
  }
  const answer = [0, 0, 0];
  for (let row = 2; row >= 0; row -= 1) {
    let value = a[row]?.[3] ?? 0;
    for (let col = row + 1; col < 3; col += 1) value -= (a[row]?.[col] ?? 0) * (answer[col] ?? 0);
    answer[row] = value / (a[row]?.[row] ?? 1);
  }
  return [answer[0] ?? 0, answer[1] ?? 0, answer[2] ?? 0];
}
