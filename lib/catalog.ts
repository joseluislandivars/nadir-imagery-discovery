export type CatalogCost = "free" | "paid";

export type Catalog = {
  id: string;
  label: string;
  providerName: string;
  sourceName: string;
  short: string;
  coverage: string;
  resolution: string;
  cost: CatalogCost;
  searchable: boolean;
  color: string;
  licenseSummary: string;
  licenseUrl: string | null;
  limitations: string;
  modality: string;
  preview: string;
  download: string;
};

export const LIMITATIONS = [
  "Nadir searches a fixed set of public catalogs. It does not index every satellite or aerial image.",
  "Sentinel-2 and Sentinel-1 come from Element 84 Earth Search, a public AWS mirror of Copernicus data, not from the Copernicus Data Space portal.",
  "Landsat and NAIP come from the Microsoft Planetary Computer mirror, not from USGS EarthExplorer.",
  "OpenAerialMap only includes imagery people have uploaded. Most places have none.",
  "Maxar Open Data is a list of disaster-response events under a non-commercial license. It is not Maxar's commercial archive, and Nadir lists events rather than every scene inside them.",
  "Planet, Maxar commercial, and Airbus archives are not searched. Those cards open the provider, where you need your own account.",
  "A preview on the map is a browse image or a rendered tile. It is not the full-resolution file.",
  "The satellite basemap is only a reference mosaic for navigation. It is not one of the scenes in the results.",
];

export const CATALOGS: Catalog[] = [
  {
    id: "sentinel-2",
    label: "Sentinel-2",
    providerName: "ESA Copernicus",
    sourceName: "Sentinel-2 Collection 1 Level-2A",
    short: "Global optical imagery, about every 5 days.",
    coverage: "Earth's land and coastal waters. Each scene is a 100 km tile.",
    resolution: "10 m true color. Other bands are 20 m or 60 m.",
    cost: "free",
    searchable: true,
    color: "#0A84FF",
    licenseSummary: "Free under the Copernicus Sentinel Data Legal Notice. Attribution is requested.",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    limitations: "The legacy pre-Collection-1 catalog is not searched, so the same pass is not listed twice.",
    modality: "Optical",
    preview: "Browse JPEG fitted to the scene bounding box.",
    download: "Public true-color GeoTIFF and spectral bands on AWS.",
  },
  {
    id: "landsat",
    label: "Landsat",
    providerName: "USGS / NASA",
    sourceName: "Landsat Collection 2 Level-2",
    short: "Global optical archive from Landsat 8 and 9.",
    coverage: "Worldwide. A given satellite repeats about every 16 days.",
    resolution: "30 m optical bands. Thermal is 100 m.",
    cost: "free",
    searchable: true,
    color: "#30D158",
    licenseSummary: "Public domain.",
    licenseUrl: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
    limitations: "Hosted by Microsoft Planetary Computer. USGS EarthExplorer is not queried.",
    modality: "Optical",
    preview: "Color tiles rendered from the red, green, and blue bands.",
    download: "Separate full-resolution bands through a short-lived Planetary Computer link. No account.",
  },
  {
    id: "naip",
    label: "NAIP",
    providerName: "USDA",
    sourceName: "National Agriculture Imagery Program",
    short: "High-resolution aerial imagery of the United States.",
    coverage: "United States only, reflown every two or three years.",
    resolution: "Usually 0.60 m or 1 m. The scene record gives the exact value.",
    cost: "free",
    searchable: true,
    color: "#FF9F0A",
    licenseSummary: "Public domain.",
    licenseUrl: null,
    limitations: "A short date range often returns nothing, because NAIP is not collected every month.",
    modality: "Aerial",
    preview: "Georeferenced tiles rendered from the orthophoto.",
    download: "Full-resolution orthophoto through a short-lived Planetary Computer link. No account.",
  },
  {
    id: "sentinel-1",
    label: "Sentinel-1",
    providerName: "ESA Copernicus",
    sourceName: "Sentinel-1 Level-1 GRD",
    short: "Radar that sees through clouds, day and night.",
    coverage: "Worldwide. This is radar backscatter, not a color photograph.",
    resolution: "About 20 m in interferometric wide mode.",
    cost: "free",
    searchable: true,
    color: "#BF5AF2",
    licenseSummary: "Free under the Copernicus Sentinel Data Legal Notice. Attribution is requested.",
    licenseUrl: "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
    limitations: "Ground-range detected products, not analysis-ready terrain-corrected backscatter.",
    modality: "Radar",
    preview: "Quicklook fitted to the scene bounding box.",
    download: "Public measurement GeoTIFFs on AWS. A polarization file is often 0.5–1.5 GB.",
  },
  {
    id: "aerial",
    label: "OpenAerialMap",
    providerName: "OpenAerialMap",
    sourceName: "Community aerial and drone imagery",
    short: "Uploads from projects, flights, and drones.",
    coverage: "Wherever someone has contributed. Coverage is sparse.",
    resolution: "Varies by upload. Often a few centimeters.",
    cost: "free",
    searchable: true,
    color: "#32ADE6",
    licenseSummary: "Set by each contributor, often a Creative Commons license.",
    licenseUrl: "https://openaerialmap.org/",
    limitations: "Files are hosted by the contributor. Some links go stale.",
    modality: "Aerial",
    preview: "The contributor's map tiles, when they published a tile set.",
    download: "The original file when the catalog publishes an HTTPS link.",
  },
  {
    id: "maxar-open",
    label: "Maxar Open Data",
    providerName: "Maxar",
    sourceName: "Maxar Open Data events",
    short: "High-resolution scenes released for disasters.",
    coverage: "Only the footprints of published activations, not a standing global archive.",
    resolution: "Typically about 0.30–0.50 m. The event index has no single measured value.",
    cost: "free",
    searchable: true,
    color: "#FF375F",
    licenseSummary: "CC BY-NC 4.0. Non-commercial use, with attribution.",
    licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
    limitations: "Nadir matches the event extent, then sends you to the event catalog for individual scenes.",
    modality: "Optical",
    preview: "No event-wide preview is published in the index Nadir uses.",
    download: "Scene files are linked from the event catalog, not downloaded from this list.",
  },
  {
    id: "planet",
    label: "Planet",
    providerName: "Planet",
    sourceName: "PlanetScope and SkySat",
    short: "Commercial daily imagery and high-resolution tasking.",
    coverage: "Global where Planet has collected or can task a satellite.",
    resolution: "About 3.7 m for PlanetScope and about 0.50 m for SkySat.",
    cost: "paid",
    searchable: false,
    color: "#8E8E93",
    licenseSummary: "Commercial license. Pricing is a subscription or a quote.",
    licenseUrl: "https://www.planet.com/",
    limitations: "Nadir does not search Planet's archive and cannot show or download its scenes.",
    modality: "Optical",
    preview: "Not available here.",
    download: "Open Planet Explorer with your own account.",
  },
  {
    id: "maxar",
    label: "Maxar",
    providerName: "Maxar",
    sourceName: "WorldView and GeoEye",
    short: "Commercial very-high-resolution archive.",
    coverage: "Global archive and tasking. This is separate from Maxar Open Data.",
    resolution: "About 0.30 m panchromatic for recent WorldView satellites.",
    cost: "paid",
    searchable: false,
    color: "#8E8E93",
    licenseSummary: "Commercial license. Price requires a quote.",
    licenseUrl: "https://www.maxar.com/",
    limitations: "Nadir does not search the commercial archive.",
    modality: "Optical",
    preview: "Not available here.",
    download: "Open Maxar Discover with your own account.",
  },
  {
    id: "airbus",
    label: "Airbus",
    providerName: "Airbus",
    sourceName: "Pléiades Neo and SPOT",
    short: "Commercial optical archive.",
    coverage: "Global archive and tasking.",
    resolution: "About 0.30 m for Pléiades Neo and about 1.5 m for SPOT.",
    cost: "paid",
    searchable: false,
    color: "#8E8E93",
    licenseSummary: "Commercial license. Price requires a quote.",
    licenseUrl: "https://www.intelligence-airbusds.com/",
    limitations: "Nadir does not search the Airbus archive.",
    modality: "Optical",
    preview: "Not available here.",
    download: "Open Airbus OneAtlas with your own account.",
  },
];

export const CATALOG_BY_ID = Object.fromEntries(CATALOGS.map((catalog) => [catalog.id, catalog])) as Record<
  string,
  Catalog
>;

export const SEARCHABLE_IDS = CATALOGS.filter((catalog) => catalog.searchable).map((catalog) => catalog.id);

export function catalogColor(id: string): string {
  return CATALOG_BY_ID[id]?.color ?? "#8E8E93";
}
