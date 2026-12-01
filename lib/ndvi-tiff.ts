import { deflateSync } from "node:zlib";
import { ensureGdalTags, planTiledGeoTiff } from "@/lib/geotiff-write";
import { encodeFloatPredictor } from "@/lib/sentinel1-stack";

const TILE = 256;

export type NdviGrid = {
  width: number;
  height: number;
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
  epsg: number;
};

/** One-band float32 NDVI GeoTIFF: native grid, NaN nodata, DEFLATE predictor 3. */
export function buildNdviTiff(samples: ArrayLike<number>, grid: NdviGrid): Uint8Array {
  ensureGdalTags();
  if (samples.length !== grid.width * grid.height || grid.width < 1 || grid.height < 1) {
    throw new Error("NDVI grid does not match the samples.");
  }
  const tilesX = Math.ceil(grid.width / TILE);
  const tilesY = Math.ceil(grid.height / TILE);
  const tiles: Uint8Array[] = [];
  for (let tileY = 0; tileY < tilesY; tileY += 1) {
    for (let tileX = 0; tileX < tilesX; tileX += 1) {
      const tile = new Float32Array(TILE * TILE);
      tile.fill(Number.NaN);
      const originX = tileX * TILE;
      const originY = tileY * TILE;
      const copyWidth = Math.min(TILE, grid.width - originX);
      const copyHeight = Math.min(TILE, grid.height - originY);
      for (let row = 0; row < copyHeight; row += 1) {
        for (let column = 0; column < copyWidth; column += 1) {
          tile[row * TILE + column] = samples[(originY + row) * grid.width + originX + column] ?? Number.NaN;
        }
      }
      tiles.push(deflateSync(encodeFloatPredictor(tile, TILE, TILE, 1)));
    }
  }
  const plan = planTiledGeoTiff({
    width: grid.width,
    height: grid.height,
    channels: 1,
    kind: "float32",
    originX: grid.originX,
    originY: grid.originY,
    pixelX: grid.pixelX,
    pixelY: grid.pixelY,
    epsg: grid.epsg,
    nodata: "nan",
    description: "NDVI",
    tileWidth: TILE,
    tileHeight: TILE,
    tileByteCounts: tiles.map((tile) => tile.length),
    bands: [{ description: "NDVI", color: "Gray" }],
  });
  const bytes = new Uint8Array(plan.totalBytes);
  bytes.set(plan.header, 0);
  let offset = plan.header.length;
  for (const tile of tiles) {
    bytes.set(tile, offset);
    offset += tile.length;
  }
  return bytes;
}
