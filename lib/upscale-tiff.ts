import { writeArrayBuffer } from "geotiff";
import { planarToChunky, upscaleCitation, type UpscaleModel } from "@/lib/upscale";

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
}): ArrayBuffer {
  const chunky = planarToChunky(options.planar, options.width, options.height, options.channels);
  const geographic = options.epsg === 4326;
  return writeArrayBuffer(chunky, {
    height: options.height,
    width: options.width,
    PhotometricInterpretation: options.channels === 3 ? 2 : 1,
    ExtraSamples: options.channels > 3 ? Array.from({ length: options.channels - 1 }, () => 0) : [],
    ModelPixelScale: [options.pixelX, options.pixelY, 0],
    ModelTiepoint: [0, 0, 0, options.originX, options.originY, 0],
    GTCitationGeoKey: upscaleCitation(options.model),
    GTRasterTypeGeoKey: 1,
    ...(geographic
      ? { GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2 }
      : { ProjectedCSTypeGeoKey: options.epsg, GTModelTypeGeoKey: 1 }),
  });
}
