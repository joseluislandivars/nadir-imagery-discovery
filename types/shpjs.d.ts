declare module "shpjs" {
  import type { FeatureCollection, Geometry } from "geojson";

  export default function shp(
    data: ArrayBuffer,
  ): Promise<FeatureCollection<Geometry | null> | FeatureCollection<Geometry | null>[]>;
}
