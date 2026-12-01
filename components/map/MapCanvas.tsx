"use client";

import * as maplibregl from "maplibre-gl";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { BASEMAPS } from "@/components/map/basemaps";
import { rectangleBetween } from "@/lib/files";
import { geometryBBox } from "@/lib/geo";
import { catalogColor } from "@/lib/catalog";
import { mapFootprints } from "@/lib/view-results";
import type { AreaGeometry, BBox, BasemapId, PreviewMode } from "@/lib/types";
import "maplibre-gl/dist/maplibre-gl.css";

maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

export type MapFootprint = {
  id: string;
  sourceId: string;
  geometry: AreaGeometry;
  selected: boolean;
};

export type MapHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  showLocation: (lng: number, lat: number, label?: string) => void;
  hideLocation: () => void;
  fit: (bbox: BBox, maxZoom?: number) => void;
  fly: (lng: number, lat: number, zoom?: number) => void;
  getView: () => { center: [number, number]; zoom: number; bounds: BBox };
};

type Preview =
  | { type: "image"; path: string; bbox: BBox }
  | { type: "tiles"; pathTemplate: string; tileSize: 256 | 512; maxZoom: number; fallbackPath: string | null; bbox: BBox | null }
  | null;

const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export const MapCanvas = forwardRef<MapHandle, {
  basemap: BasemapId;
  aoi: AreaGeometry | null;
  footprints: MapFootprint[];
  showFootprints: boolean;
  preview: Preview;
  opacity: number;
  drawMode: boolean;
  sheetOpen: boolean;
  onDraw: (geometry: AreaGeometry) => void;
  onView: (view: { center: [number, number]; zoom: number; bounds: BBox }) => void;
  onReady: () => void;
  onPreviewError: () => void;
}>(function MapCanvas(
  { basemap, aoi, footprints, showFootprints, preview, opacity, drawMode, sheetOpen, onDraw, onView, onReady, onPreviewError },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const locationRef = useRef<[number, number] | null>(null);
  const locationLabelRef = useRef<string | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const overlayRef = useRef({ aoi, footprints, showFootprints, preview, opacity });
  const onViewRef = useRef(onView);
  const onReadyRef = useRef(onReady);
  const onDrawRef = useRef(onDraw);
  const onPreviewErrorRef = useRef(onPreviewError);
  const basemapRef = useRef(basemap);
  const appliedBasemap = useRef<BasemapId>("satellite");
  overlayRef.current = { aoi, footprints, showFootprints, preview, opacity };
  basemapRef.current = basemap;
  onViewRef.current = onView;
  onReadyRef.current = onReady;
  onDrawRef.current = onDraw;
  onPreviewErrorRef.current = onPreviewError;

  useImperativeHandle(ref, () => ({
    zoomIn: () => mapRef.current?.zoomIn(),
    zoomOut: () => mapRef.current?.zoomOut(),
    fit: (bbox, maxZoom) => fitBounds(mapRef.current, bbox, maxZoom),
    fly: (lng, lat, zoom = 12) => {
      const map = mapRef.current;
      if (!map) return;
      whenStyleReady(map, () => map.jumpTo({ center: [lng, lat], zoom }));
    },
    getView: () => readView(mapRef.current),
    showLocation: (lng, lat, label) => {
      locationRef.current = [lng, lat];
      locationLabelRef.current = label ?? null;
      syncOverlays(mapRef.current);
    },
    hideLocation: () => {
      locationRef.current = null;
      locationLabelRef.current = null;
      syncOverlays(mapRef.current);
    },
  }));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS.satellite,
      center: [0, 20],
      zoom: 1.6,
      attributionControl: false,
      maxZoom: 22,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");
    map.on("load", () => {
      readyRef.current = true;
      map.resize();
      const wanted = basemapRef.current;
      const finish = () => {
        syncOverlays(map);
        onReadyRef.current();
      };
      if (wanted === appliedBasemap.current) finish();
      else {
        appliedBasemap.current = wanted;
        map.setStyle(BASEMAPS[wanted]);
        map.once("style.load", finish);
      }
    });
    map.on("moveend", () => onViewRef.current(readView(map)));
    mapRef.current = map;
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || appliedBasemap.current === basemap) return;
    appliedBasemap.current = basemap;
    map.setStyle(BASEMAPS[basemap]);
    map.once("style.load", () => syncOverlays(map));
  }, [basemap]);

  useEffect(() => {
    if (!readyRef.current) return;
    syncOverlays(mapRef.current);
  }, [aoi, footprints, showFootprints, preview, opacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    if (!drawMode) {
      map.dragPan.enable();
      map.boxZoom.enable();
      map.getCanvas().style.cursor = "";
      return;
    }
    map.dragPan.disable();
    map.boxZoom.disable();
    map.getCanvas().style.cursor = "crosshair";
    let start: maplibregl.LngLat | null = null;
    const down = (event: maplibregl.MapMouseEvent) => {
      start = event.lngLat;
    };
    const move = (event: maplibregl.MapMouseEvent) => {
      if (!start) return;
      setGeoJSON(map, "draft", rectangleBetween([start.lng, start.lat], [event.lngLat.lng, event.lngLat.lat]));
    };
    const up = (event: maplibregl.MapMouseEvent) => {
      if (!start) return;
      const geometry = rectangleBetween([start.lng, start.lat], [event.lngLat.lng, event.lngLat.lat]);
      start = null;
      setGeoJSON(map, "draft", null);
      const [west, south, east, north] = geometryBBox(geometry);
      if (Math.abs(east - west) < 0.002 && Math.abs(north - south) < 0.002) return;
      onDrawRef.current(geometry);
    };
    map.on("mousedown", down);
    map.on("mousemove", move);
    map.on("mouseup", up);
    return () => {
      map.off("mousedown", down);
      map.off("mousemove", move);
      map.off("mouseup", up);
      map.dragPan.enable();
      map.boxZoom.enable();
      map.getCanvas().style.cursor = "";
      setGeoJSON(map, "draft", null);
    };
  }, [drawMode]);

  useEffect(() => {
    const previewPath = preview?.type === "image" ? preview.path : null;
    if (!previewPath) return;
    const image = new Image();
    image.onload = () => undefined;
    image.onerror = () => onPreviewErrorRef.current();
    image.src = previewPath;
  }, [preview]);

const pendingSync = new WeakMap<maplibregl.Map, boolean>();

function syncOverlays(map: maplibregl.Map | null) {
  if (!map) return;
  placeLocationLabel(map, locationRef.current, locationLabelRef.current, markerRef);
  if (!map.isStyleLoaded()) {
    if (!pendingSync.get(map)) {
      pendingSync.set(map, true);
      map.once("idle", () => {
        pendingSync.set(map, false);
        syncOverlays(map);
      });
    }
    return;
  }
    ensureBase(map);
    const overlay = overlayRef.current;
    const shownFootprints = mapFootprints(overlay.footprints, overlay.showFootprints);
    setGeoJSON(
      map,
      "footprints",
      shownFootprints.length
        ? {
            type: "FeatureCollection",
            features: shownFootprints.map((footprint) => ({
              type: "Feature",
              properties: {
                color: catalogColor(footprint.sourceId),
                selected: footprint.selected ? 1 : 0,
              },
              geometry: footprint.geometry,
            })),
          }
        : empty,
    );
    setGeoJSON(map, "aoi", overlay.aoi);
    setGeoJSON(
      map,
      "location",
      locationRef.current
        ? {
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: locationRef.current },
          }
        : null,
    );
    const visibility = shownFootprints.length > 0 ? "visible" : "none";
    map.setLayoutProperty("footprints-fill", "visibility", visibility);
    map.setLayoutProperty("footprints-line", "visibility", visibility);
    applyPreview(map, overlay.preview, overlay.opacity);
  }

  return (
    <div
      ref={containerRef}
      className="map-root"
      data-sheet={sheetOpen ? "open" : "closed"}
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
    />
  );
});

function ensureBase(map: maplibregl.Map) {
  if (!map.getSource("footprints")) {
    map.addSource("footprints", { type: "geojson", data: empty });
    map.addLayer({
      id: "footprints-fill",
      type: "fill",
      source: "footprints",
      paint: { "fill-color": ["get", "color"], "fill-opacity": 0.12 },
    });
    map.addLayer({
      id: "footprints-line",
      type: "line",
      source: "footprints",
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", ["==", ["get", "selected"], 1], 2.75, 1.25],
      },
    });
  }
  if (!map.getSource("aoi")) {
    map.addSource("aoi", { type: "geojson", data: empty });
    map.addLayer({
      id: "aoi-fill",
      type: "fill",
      source: "aoi",
      paint: { "fill-color": "#0071e3", "fill-opacity": 0.08 },
    });
    map.addLayer({
      id: "aoi-line",
      type: "line",
      source: "aoi",
      paint: { "line-color": "#0071e3", "line-width": 2, "line-dasharray": [1.4, 1] },
    });
  }
  if (!map.getSource("draft")) {
    map.addSource("draft", { type: "geojson", data: empty });
    map.addLayer({
      id: "draft-line",
      type: "line",
      source: "draft",
      paint: { "line-color": "#0071e3", "line-width": 2 },
    });
  }
  if (!map.getSource("location")) {
    map.addSource("location", { type: "geojson", data: empty });
    map.addLayer({
      id: "location-dot",
      type: "circle",
      source: "location",
      paint: {
        "circle-radius": 7,
        "circle-color": "#0071e3",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
      },
    });
  }
}

function placeLocationLabel(
  map: maplibregl.Map,
  point: [number, number] | null,
  label: string | null,
  markerRef: { current: maplibregl.Marker | null },
) {
  if (!point || !label) {
    markerRef.current?.remove();
    markerRef.current = null;
    return;
  }
  let marker = markerRef.current;
  if (!marker) {
    const element = document.createElement("div");
    element.className = "location-pin";
    element.appendChild(document.createElement("span"));
    marker = new maplibregl.Marker({ element, anchor: "top", offset: [0, 12] }).setLngLat(point).addTo(map);
    markerRef.current = marker;
  } else {
    marker.setLngLat(point);
  }
  const caption = marker.getElement().querySelector("span");
  if (caption) caption.textContent = label;
}

const previewKeys = new WeakMap<maplibregl.Map, string>();

function applyPreview(map: maplibregl.Map, preview: Preview, opacity: number) {
  const key = preview ? JSON.stringify(preview) : "";
  if (previewKeys.get(map) === key && (map.getLayer("preview") || map.getLayer("preview-fallback"))) {
    if (map.getLayer("preview")) map.setPaintProperty("preview", "raster-opacity", opacity);
    if (map.getLayer("preview-fallback")) map.setPaintProperty("preview-fallback", "raster-opacity", opacity);
    return;
  }
  previewKeys.set(map, key);
  for (const id of ["preview", "preview-fallback"]) {
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
  }
  if (!preview) return;
  const before = map.getLayer("footprints-line") ? "footprints-line" : undefined;
  if (preview.type === "image") {
    addImageOverlay(map, "preview", preview.path, preview.bbox, opacity, before);
    return;
  }
  if (preview.fallbackPath && preview.bbox) addImageOverlay(map, "preview-fallback", preview.fallbackPath, preview.bbox, opacity, before);
  map.addSource("preview", {
    type: "raster",
    tiles: [preview.pathTemplate],
    tileSize: preview.tileSize,
    maxzoom: preview.maxZoom,
    ...(preview.bbox ? { bounds: preview.bbox } : {}),
  });
  map.addLayer({ id: "preview", type: "raster", source: "preview", paint: { "raster-opacity": opacity, "raster-fade-duration": 0 } }, before);
}

function addImageOverlay(map: maplibregl.Map, id: string, url: string, bbox: BBox, opacity: number, before?: string) {
  const [west, south, east, north] = bbox;
  map.addSource(id, {
    type: "image",
    url,
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
  });
  map.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": opacity, "raster-fade-duration": 0 } }, before);
}

function setGeoJSON(map: maplibregl.Map, id: string, data: AreaGeometry | GeoJSON.Feature | GeoJSON.FeatureCollection | null) {
  const source = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  if (!source) return;
  if (!data) {
    source.setData(empty);
    return;
  }
  if (data.type === "Polygon" || data.type === "MultiPolygon") {
    source.setData({ type: "Feature", properties: {}, geometry: data });
    return;
  }
  source.setData(data);
}

const cameraGeneration = new WeakMap<maplibregl.Map, number>();

function whenStyleReady(map: maplibregl.Map, run: () => void) {
  const generation = (cameraGeneration.get(map) ?? 0) + 1;
  cameraGeneration.set(map, generation);
  const finish = () => {
    if (cameraGeneration.get(map) !== generation) return;
    run();
  };
  if (map.isStyleLoaded()) {
    finish();
    return;
  }
  map.once("style.load", finish);
  map.once("idle", finish);
}

function fitBounds(map: maplibregl.Map | null, bbox: BBox, maxZoom = 15) {
  if (!map) return;
  whenStyleReady(map, () => {
    const mobile = window.innerWidth < 768;
    map.fitBounds(
    [
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]],
    ],
    {
      padding: mobile
        ? { top: 150, bottom: 300, left: 28, right: 28 }
        : { top: 80, bottom: 70, left: 90, right: 460 },
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700,
      maxZoom,
    },
    );
  });
}

function readView(map: maplibregl.Map | null): { center: [number, number]; zoom: number; bounds: BBox } {
  if (!map) return { center: [0, 20], zoom: 1.6, bounds: [-180, -60, 180, 80] };
  const center = map.getCenter();
  const bounds = map.getBounds();
  return {
    center: [center.lng, center.lat],
    zoom: map.getZoom(),
    bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
  };
}

export function previewFromResult(preview: PreviewMode, bbox: BBox | null): Preview {
  if (preview.type === "image" && bbox) return { type: "image", path: preview.path, bbox };
  if (preview.type === "tiles") {
    return {
      type: "tiles",
      pathTemplate: preview.pathTemplate,
      tileSize: preview.tileSize,
      maxZoom: preview.maxZoom,
      fallbackPath: preview.fallbackPath,
      bbox,
    };
  }
  return null;
}
