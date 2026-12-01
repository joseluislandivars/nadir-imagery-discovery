import { randomUUID } from "node:crypto";
import gdal from "gdal-async";
import { AreaError } from "@/lib/geo";
import type { BBox } from "@/lib/types";

export type LocalBand = {
  path: string;
  description: string;
  scale: number;
  offset: number;
  nodata: number;
  kind: "int16" | "uint8";
  color?: string;
};

/** Stack single-band COGs with GDAL. Nearest neighbor keeps the original samples. */
export function stackLocalBands(bands: LocalBand[], bbox: BBox | null, maxEdge: number): Buffer {
  if (bands.length === 0) throw new AreaError("That download is not available.");
  const token = randomUUID();
  const open: gdal.Dataset[] = [];
  const temps: string[] = [];
  const release = (path: string) => {
    try {
      gdal.vsimem.release(path);
    } catch {
      /* already released or a disk path */
    }
  };
  try {
    const sources = bands.map((band) => {
      const dataset = gdal.open(band.path);
      open.push(dataset);
      return dataset;
    });
    const prepared = bbox
      ? sources.map((dataset, index) => clipDataset(dataset, bbox, `/vsimem/hls-${token}-c${index}.tif`, bands[index]!, temps))
      : sources;
    prepared.forEach((dataset) => {
      if (!open.includes(dataset)) open.push(dataset);
    });
    const width = prepared[0]!.rasterSize.x;
    const height = prepared[0]!.rasterSize.y;
    if (width < 2 || height < 2 || width > maxEdge || height > maxEdge) throw new AreaError("That download is not available.");
    const aligned = prepared.map((dataset, index) => {
      if (dataset.rasterSize.x === width && dataset.rasterSize.y === height) return dataset;
      const warped = warpDataset(dataset, prepared[0]!, `/vsimem/hls-${token}-w${index}.tif`, bands[index]!.kind);
      temps.push(`/vsimem/hls-${token}-w${index}.tif`);
      open.push(warped);
      return warped;
    });
    const xml = gdal.wrapVRT({
      bands: aligned.map((dataset, index) => ({
        sources: [dataset.bands.get(1)],
        description: bands[index]!.description,
        dataType: bands[index]!.kind === "uint8" ? gdal.GDT_Byte : gdal.GDT_Int16,
      })),
    });
    const vrtPath = `/vsimem/hls-${token}.vrt`;
    gdal.vsimem.set(Buffer.from(xml), vrtPath);
    temps.push(vrtPath);
    const vrt = gdal.open(vrtPath);
    open.push(vrt);
    const outPath = `/vsimem/hls-${token}.tif`;
    const out = gdal.translate(outPath, vrt, ["-of", "GTiff", "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES"]);
    open.push(out);
    for (let index = 0; index < bands.length; index += 1) {
      const band = out.bands.get(index + 1);
      const spec = bands[index]!;
      band.scale = spec.scale;
      band.offset = spec.offset;
      band.noDataValue = spec.nodata;
      if (spec.color && spec.color !== "Undefined") band.colorInterpretation = spec.color;
    }
    out.flush();
    out.close();
    open.pop();
    for (const dataset of open) {
      try {
        dataset.close();
      } catch {
        /* already closed */
      }
    }
    open.length = 0;
    const bytes = gdal.vsimem.release(outPath);
    for (const path of temps) release(path);
    return bytes;
  } catch (error) {
    for (const dataset of open) {
      try {
        dataset.close();
      } catch {
        /* already closed */
      }
    }
    for (const path of temps) release(path);
    if (error instanceof AreaError) throw error;
    throw new AreaError("That download is not available.");
  }
}

function clipDataset(dataset: gdal.Dataset, bbox: BBox, dest: string, band: LocalBand, temps: string[]): gdal.Dataset {
  temps.push(dest);
  const [west, south, east, north] = bbox;
  return gdal.translate(dest, dataset, [
    "-of",
    "GTiff",
    "-ot",
    band.kind === "uint8" ? "Byte" : "Int16",
    "-r",
    "near",
    "-projwin",
    String(west),
    String(north),
    String(east),
    String(south),
    "-projwin_srs",
    "EPSG:4326",
    "-a_nodata",
    String(band.nodata),
  ]);
}

function warpDataset(dataset: gdal.Dataset, grid: gdal.Dataset, dest: string, kind: LocalBand["kind"]): gdal.Dataset {
  const transform = grid.geoTransform;
  if (!transform) throw new AreaError("That download is not available.");
  const width = grid.rasterSize.x;
  const height = grid.rasterSize.y;
  const minX = transform[0] ?? 0;
  const maxY = transform[3] ?? 0;
  const maxX = minX + width * (transform[1] ?? 0);
  const minY = maxY + height * (transform[5] ?? 0);
  return gdal.warp(dest, null, [dataset], [
    "-r",
    "near",
    "-te",
    String(Math.min(minX, maxX)),
    String(Math.min(minY, maxY)),
    String(Math.max(minX, maxX)),
    String(Math.max(minY, maxY)),
    "-ts",
    String(width),
    String(height),
    "-ot",
    kind === "uint8" ? "Byte" : "Int16",
  ]);
}
