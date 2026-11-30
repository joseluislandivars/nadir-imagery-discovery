import type { StyleSpecification } from "maplibre-gl";
import type { BasemapId } from "@/lib/types";

export const BASEMAPS: Record<BasemapId, string | StyleSpecification> = {
  satellite: {
    version: 8,
    sources: {
      satellite: {
        type: "raster",
        tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
        tileSize: 256,
        attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      },
    },
    layers: [{ id: "satellite", type: "raster", source: "satellite" }],
  },
  cloudless: {
    version: 8,
    sources: {
      cloudless: {
        type: "raster",
        tiles: [
          "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg",
        ],
        tileSize: 256,
        attribution: "Sentinel-2 cloudless © ESA, produced by EOX",
      },
    },
    layers: [{ id: "cloudless", type: "raster", source: "cloudless" }],
  },
  streets: "https://tiles.openfreemap.org/styles/liberty",
};

export const BASEMAP_LABELS: { id: BasemapId; label: string; detail: string }[] = [
  { id: "satellite", label: "Satellite", detail: "Reference mosaic for navigation. Not a catalog scene." },
  { id: "cloudless", label: "Cloudless", detail: "Sentinel-2 mosaic from EOX. A basemap, not a scene search." },
  { id: "streets", label: "Streets", detail: "OpenFreeMap, from OpenStreetMap." },
];
