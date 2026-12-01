export type BBox = [west: number, south: number, east: number, north: number];

export type Position = [number, number];

export type GeoPolygon = {
  type: "Polygon";
  coordinates: Position[][];
};

export type GeoMultiPolygon = {
  type: "MultiPolygon";
  coordinates: Position[][][];
};

export type AreaGeometry = GeoPolygon | GeoMultiPolygon;

export type PriceKind = "free" | "quote" | "subscription" | "unknown";

export type AccessKind = "open" | "restricted" | "order" | "unavailable";

export type PreviewMode =
  | {
      type: "image";
      /** Same-origin path. The browse image is fitted to the scene bounding box. */
      path: string;
      placement: "bbox";
    }
  | {
      type: "tiles";
      /** MapLibre template with {z}, {x}, and {y}. */
      pathTemplate: string;
      tileSize: 256 | 512;
      maxZoom: number;
      /** Quick image shown until tiles arrive, or if the tile service fails. */
      fallbackPath: string | null;
    }
  | {
      type: "none";
      reason: string;
    };

export type AssetLink = {
  id: string;
  title: string;
  role: "full" | "browse";
  mediaType: string | null;
  sizeBytes: number | null;
  /** Direct HTTPS link for a public file. */
  href: string | null;
  /** Same-origin route that redirects to a short-lived provider link. */
  downloadPath: string | null;
  hostLabel: string;
};

export type ImageryResult = {
  id: string;
  sourceId: string;
  providerName: string;
  sourceName: string;
  itemId: string;
  title: string;
  acquiredAt: string | null;
  acquiredLabel: string;
  resolutionMeters: number | null;
  resolutionLabel: string;
  resolutionNote: string | null;
  cloudCover: number | null;
  cloudLabel: string;
  /** Sentinel-2 cloud percent inside the drawn area. The tile value stays in cloudCover. */
  areaCloudCover?: number | null;
  priceKind: PriceKind;
  priceLabel: string;
  accessKind: AccessKind;
  accessLabel: string;
  licenseName: string | null;
  licenseUrl: string | null;
  licenseNote: string | null;
  footprint: AreaGeometry | null;
  bbox: BBox | null;
  /** Thumbnail for the list. May be a provider URL used only in an img tag. */
  cardImage: string | null;
  preview: PreviewMode;
  previewNote: string;
  fullResolutionNote: string;
  assets: AssetLink[];
  externalUrl: string | null;
  externalLabel: string | null;
  extras: { label: string; value: string }[];
  warnings: string[];
  shareAccessNote: string;
  needsOwnAccount: boolean;
  catalogLink: boolean;
  coverageNote: string;
};

export type SourceStatus = {
  id: string;
  status: "ok" | "error" | "skipped";
  message: string | null;
  matched: number | null;
  returned: number;
  /** Another page of this catalog is available. */
  more: boolean;
  token: string | null;
  nextPage: number | null;
};

export type SearchResponse = {
  results: ImageryResult[];
  sources: SourceStatus[];
  limitations: string[];
  searchedAt: string;
};

export type SearchRequest = {
  geometry: AreaGeometry;
  from: string;
  to: string;
  cloudCoverMax: number | null;
  sources?: string[];
  match?: "point" | "polygon";
  /** Longitude, latitude. Set when match is point. */
  point?: [number, number];
  sort?: ResultSort;
  /** Continuation from the previous STAC page for one catalog. */
  token?: string;
  page?: number;
};

export type PlaceSuggestion = {
  id: string;
  label: string;
  detail: string;
  lng: number;
  lat: number;
  bbox: BBox | null;
};

export type FavoriteKind = "place" | "area" | "imagery";

export type Favorite = {
  id: string;
  savedAt: string;
  kind: FavoriteKind;
  title: string;
  subtitle: string;
  center: [number, number];
  zoom: number;
  geometry: AreaGeometry | null;
  result: ImageryResult | null;
  /** Place or file name stored with a scene, so restoring the scene does not rename the area. */
  areaName?: string | null;
};

export type ShareState = {
  lat: number;
  lng: number;
  zoom: number;
  geometry: AreaGeometry | null;
  geometrySimplified: boolean;
  match: SearchMatch;
  point: [number, number] | null;
  from: string | null;
  to: string | null;
  cloud: number | null;
  access: "all" | "free" | "paid" | null;
  item: string | null;
  basemap: "satellite" | "cloudless" | "streets" | "none" | null;
  sort: ResultSort | null;
};

export type AccessFilter = "all" | "free" | "paid";
export type ResultSort = "newest" | "oldest" | "sharpest" | "clearest";

export type SearchMatch = "area" | "point" | "polygon";
export type BasemapId = "satellite" | "cloudless" | "streets" | "none";
