import { writeGeoTiff, type BandSpec, type ColorName } from "@/lib/geotiff-write";
import { planarToChunky, upscaleBandNames, upscaleCitation, upscaleDescription, type UpscaleModel } from "@/lib/upscale";

const COLORS: Record<string, ColorName> = {
  B4: "Red",
  B3: "Green",
  B2: "Blue",
  R: "Red",
  G: "Green",
  B: "Blue",
};

export function writeUpscaleGeotiff(options: {
  planar: Float32Array;
  width: number;
  height: number;
  channels: number;
  originX: number;
  originY: number;
  pixelX: number;
  pixelY: number;
  epsg: number;
  model: UpscaleModel;
  source: string;
  boaAddOffset?: number;
  visual?: Uint8Array;
}): ArrayBuffer {
  const names = upscaleBandNames(options.model);
  const boaAddOffset = options.boaAddOffset ?? 0;
  const bands: BandSpec[] = names.slice(0, options.channels).map((name) => ({
    description: name,
    color: COLORS[name] ?? "Undefined",
  }));
  if (options.visual) {
    return writeGeoTiff({
      samples: options.visual,
      width: options.width,
      height: options.height,
      channels: 3,
      kind: "uint8",
      originX: options.originX,
      originY: options.originY,
      pixelX: options.pixelX,
      pixelY: options.pixelY,
      epsg: options.epsg,
      description: upscaleDescription(options.model, options.source, boaAddOffset),
      citation: upscaleCitation(options.model),
      bands,
    });
  }
  return writeGeoTiff({
    samples: planarToChunky(options.planar, options.width, options.height, options.channels),
    width: options.width,
    height: options.height,
    channels: options.channels,
    kind: "float32",
    originX: options.originX,
    originY: options.originY,
    pixelX: options.pixelX,
    pixelY: options.pixelY,
    epsg: options.epsg,
    description: upscaleDescription(options.model, options.source, boaAddOffset),
    citation: upscaleCitation(options.model),
    nodata: "nan",
    bands,
    datasetItems: options.model.id === "sen2sr" ? [{ name: "BOA_ADD_OFFSET", value: String(boaAddOffset), role: "offset" }] : undefined,
  });
}
