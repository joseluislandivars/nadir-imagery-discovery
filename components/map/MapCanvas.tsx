"use client";

import * as maplibregl from "maplibre-gl";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { useLocale } from "@/components/locale";
import { translate } from "@/lib/i18n";
import { BASEMAPS } from "@/components/map/basemaps";
import { styleKeepingCamera } from "@/lib/map-style";
import { northeastCorner } from "@/lib/aoi-view";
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
  pillOpen: boolean;
  cardOpen: boolean;
  showAoi: boolean;
  onHideAoi: () => void;
  measureActive: boolean;
  measureData: GeoJSON.FeatureCollection | null;
  measureLabel: string | null;
  measureAnchor: [number, number] | null;
  onMeasurePoint: (lng: number, lat: number) => void;
  onMeasureCursor: (lng: number, lat: number) => void;
  onMeasureFinish: () => void;
  onMeasureEnd: () => void;
  onClearMeasure: () => void;
  onDraw: (geometry: AreaGeometry) => void;
  onView: (view: { center: [number, number]; zoom: number; bounds: BBox }) => void;
  onReady: () => void;
  onPreviewError: () => void;
}>(function MapCanvas(
  {
    basemap,
    aoi,
    footprints,
    showFootprints,
    preview,
    opacity,
    drawMode,
    sheetOpen,
    pillOpen,
    cardOpen,
    showAoi,
    onHideAoi,
    measureActive,
    measureData,
    measureLabel,
    measureAnchor,
    onMeasurePoint,
    onMeasureCursor,
    onMeasureFinish,
    onMeasureEnd,
    onClearMeasure,
    onDraw,
    onView,
    onReady,
    onPreviewError,
  },
  ref,
) {
  const locale = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const locationRef = useRef<[number, number] | null>(null);
  const locationLabelRef = useRef<string | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const overlayRef = useRef({ aoi, footprints, showFootprints, preview, opacity, showAoi, measureData, measureLabel, measureAnchor });
  const onHideAoiRef = useRef(onHideAoi);
  const closeRef = useRef<maplibregl.Marker | null>(null);
  const measureMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onMeasurePointRef = useRef(onMeasurePoint);
  const onMeasureCursorRef = useRef(onMeasureCursor);
  const onMeasureFinishRef = useRef(onMeasureFinish);
  const onMeasureEndRef = useRef(onMeasureEnd);
  const onClearMeasureRef = useRef(onClearMeasure);
  const onViewRef = useRef(onView);
  const onReadyRef = useRef(onReady);
  const onDrawRef = useRef(onDraw);
  const onPreviewErrorRef = useRef(onPreviewError);
  const basemapRef = useRef(basemap);
  const appliedBasemap = useRef<BasemapId>("satellite");
  overlayRef.current = { aoi, footprints, showFootprints, preview, opacity, showAoi, measureData, measureLabel, measureAnchor };
  onHideAoiRef.current = onHideAoi;
  onMeasurePointRef.current = onMeasurePoint;
  onMeasureCursorRef.current = onMeasureCursor;
  onMeasureFinishRef.current = onMeasureFinish;
  onMeasureEndRef.current = onMeasureEnd;
  onClearMeasureRef.current = onClearMeasure;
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
        applyBasemap(map, wanted, finish);
      }
    });
    map.on("moveend", () => onViewRef.current(readView(map)));
    const tileRetries = new Map<string, number>();
    let styleRetries = 0;
    map.on("error", (event) => {
      const sourceId = (event as { sourceId?: string }).sourceId;
      if (sourceId) {
        const count = (tileRetries.get(sourceId) ?? 0) + 1;
        if (count > 3) return;
        tileRetries.set(sourceId, count);
        window.setTimeout(() => {
          if (mapRef.current !== map || !map.getSource(sourceId)) return;
          map.refreshTiles(sourceId);
        }, 400 * count);
        return;
      }
      if (styleRetries >= 2 || map.isStyleLoaded()) return;
      styleRetries += 1;
      window.setTimeout(() => {
        if (mapRef.current !== map) return;
        applyBasemap(map, basemapRef.current, () => syncOverlays(map));
      }, 600 * styleRetries);
    });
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
    applyBasemap(map, basemap, () => syncOverlays(map));
  }, [basemap]);

  useEffect(() => {
    if (!readyRef.current) return;
    syncOverlays(mapRef.current);
  }, [aoi, footprints, showFootprints, preview, opacity, showAoi, measureData, measureLabel, measureAnchor, locale]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let disposed = false;
    let cleanup = () => {};
    const arm = () => {
      cleanup();
      if (!disposed) cleanup = attachDraw(map);
    };
    if (readyRef.current || map.loaded()) {
      readyRef.current = true;
      arm();
    } else {
      map.once("load", arm);
    }
    return () => {
      disposed = true;
      map.off("load", arm);
      cleanup();
    };

    function attachDraw(target: maplibregl.Map): () => void {
      if (!drawMode) {
        target.dragPan.enable();
        target.boxZoom.enable();
        target.doubleClickZoom.enable();
        target.getCanvas().style.cursor = "";
        setGeoJSON(target, "draft", null);
        return () => {};
      }
      target.dragPan.disable();
      target.boxZoom.disable();
      target.doubleClickZoom.disable();
      target.getCanvas().style.cursor = "crosshair";
      let drag: { origin: maplibregl.LngLat; point: maplibregl.Point; moved: boolean } | null = null;
      let points: [number, number][] = [];
      let finished = false;

      const draftLine = (cursor?: [number, number]) => {
        const coordinates = cursor ? [...points, cursor] : points.slice();
        if (coordinates.length < 2) {
          setGeoJSON(target, "draft", null);
          return;
        }
        setGeoJSON(target, "draft", {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates },
        });
      };

      const closePolygon = () => {
        const first = points[0];
        if (points.length < 3 || !first) return;
        const ring = [...points, first];
        points = [];
        setGeoJSON(target, "draft", null);
        onDrawRef.current({ type: "Polygon", coordinates: [ring] });
      };

      const down = (event: maplibregl.MapMouseEvent) => {
        if (event.originalEvent.button !== 0) return;
        drag = { origin: event.lngLat, point: event.point, moved: false };
        finished = false;
      };

      const move = (event: maplibregl.MapMouseEvent) => {
        if (drag) {
          const dx = event.point.x - drag.point.x;
          const dy = event.point.y - drag.point.y;
          if (Math.hypot(dx, dy) > 5) drag.moved = true;
          if (drag.moved) {
            setGeoJSON(target, "draft", rectangleBetween([drag.origin.lng, drag.origin.lat], [event.lngLat.lng, event.lngLat.lat]));
          }
          return;
        }
        if (points.length > 0) draftLine([event.lngLat.lng, event.lngLat.lat]);
      };

      const finish = (lngLat: maplibregl.LngLat, point: { x: number; y: number }) => {
        if (!drag || finished) return;
        finished = true;
        const moved = drag.moved;
        const origin = drag.origin;
        drag = null;
        if (moved) {
          const geometry = rectangleBetween([origin.lng, origin.lat], [lngLat.lng, lngLat.lat]);
          points = [];
          setGeoJSON(target, "draft", null);
          const [west, south, east, north] = geometryBBox(geometry);
          if (east === west || north === south) return;
          onDrawRef.current(geometry);
          return;
        }
        if (points.length >= 3 && points[0]) {
          const first = target.project(points[0]);
          if (Math.hypot(first.x - point.x, first.y - point.y) < 22) {
            closePolygon();
            return;
          }
        }
        points.push([lngLat.lng, lngLat.lat]);
        draftLine();
      };

      const up = (event: maplibregl.MapMouseEvent) => finish(event.lngLat, event.point);

      const windowUp = (event: MouseEvent) => {
        if (!drag?.moved) return;
        const rect = target.getCanvas().getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        finish(target.unproject([point.x, point.y]), point);
      };

      const doubleClick = (event: maplibregl.MapMouseEvent) => {
        event.preventDefault();
        if (points.length >= 3) closePolygon();
      };

      target.on("mousedown", down);
      target.on("mousemove", move);
      target.on("mouseup", up);
      target.on("dblclick", doubleClick);
      window.addEventListener("mouseup", windowUp);
      return () => {
        target.off("mousedown", down);
        target.off("mousemove", move);
        target.off("mouseup", up);
        target.off("dblclick", doubleClick);
        window.removeEventListener("mouseup", windowUp);
        target.dragPan.enable();
        target.boxZoom.enable();
        target.doubleClickZoom.enable();
        target.getCanvas().style.cursor = "";
        setGeoJSON(target, "draft", null);
      };
    }
  }, [drawMode]);

  useEffect(() => {
    const previewPath = preview?.type === "image" ? preview.path : null;
    if (!previewPath) return;
    const image = new Image();
    image.onload = () => undefined;
    image.onerror = () => {
      onPreviewErrorRef.current();
    };
    image.src = previewPath;
  }, [preview]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cleanup = () => {};
    const arm = () => {
      cleanup();
      cleanup = attachMeasure(map);
    };
    if (readyRef.current || map.loaded()) arm();
    else map.once("load", arm);
    return () => {
      map.off("load", arm);
      cleanup();
    };

    function attachMeasure(target: maplibregl.Map): () => void {
      if (!measureActive || drawMode) {
        if (!drawMode) {
          target.doubleClickZoom.enable();
          target.getCanvas().style.cursor = "";
        }
        return () => {};
      }
      target.doubleClickZoom.disable();
      target.getCanvas().style.cursor = "crosshair";
      const click = (event: maplibregl.MapMouseEvent) => {
        if (event.originalEvent.button !== 0 || event.originalEvent.detail > 1) return;
        onMeasurePointRef.current(event.lngLat.lng, event.lngLat.lat);
      };
      const move = (event: maplibregl.MapMouseEvent) => onMeasureCursorRef.current(event.lngLat.lng, event.lngLat.lat);
      const doubleClick = (event: maplibregl.MapMouseEvent) => {
        event.preventDefault();
        onMeasureFinishRef.current();
      };
      const contextMenu = (event: MouseEvent) => {
        event.preventDefault();
        onMeasureEndRef.current();
      };
      const canvas = target.getCanvas();
      target.on("click", click);
      target.on("mousemove", move);
      target.on("dblclick", doubleClick);
      canvas.addEventListener("contextmenu", contextMenu);
      return () => {
        target.off("click", click);
        target.off("mousemove", move);
        target.off("dblclick", doubleClick);
        canvas.removeEventListener("contextmenu", contextMenu);
        target.doubleClickZoom.enable();
        if (!drawMode) target.getCanvas().style.cursor = "";
      };
    }
  }, [measureActive, drawMode]);

const pendingSync = new WeakMap<maplibregl.Map, boolean>();

function syncOverlays(map: maplibregl.Map | null) {
  if (!map) return;
  const shown = overlayRef.current.showAoi;
  const language = localeRef.current;
  placeAoiClose(map, shown ? overlayRef.current.aoi : null, closeRef, () => onHideAoiRef.current(), language);
  placeMeasureLabel(map, overlayRef.current.measureAnchor, overlayRef.current.measureLabel, measureMarkerRef, () => onClearMeasureRef.current(), language);
  placeLocationLabel(map, shown ? locationRef.current : null, shown ? locationLabelRef.current : null, markerRef, language);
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
    setGeoJSON(map, "aoi", overlay.showAoi ? overlay.aoi : null);
    setGeoJSON(map, "measure", overlay.measureData);
    setGeoJSON(
      map,
      "location",
      overlay.showAoi && locationRef.current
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
    <div className="map-root" data-sheet={sheetOpen ? "open" : "closed"} data-pill={pillOpen ? "open" : "closed"} data-card={cardOpen ? "open" : "closed"} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
    </div>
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
  if (!map.getSource("measure")) {
    map.addSource("measure", { type: "geojson", data: empty });
    map.addLayer({
      id: "measure-fill",
      type: "fill",
      source: "measure",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": "#1d1d1f", "fill-opacity": 0.08 },
    });
    map.addLayer({
      id: "measure-line",
      type: "line",
      source: "measure",
      filter: ["!=", ["geometry-type"], "Point"],
      paint: { "line-color": "#1d1d1f", "line-width": 2 },
    });
    map.addLayer({
      id: "measure-points",
      type: "circle",
      source: "measure",
      filter: ["any", ["==", ["geometry-type"], "Point"], ["==", ["geometry-type"], "MultiPoint"]],
      paint: { "circle-radius": 4, "circle-color": "#1d1d1f", "circle-stroke-width": 2, "circle-stroke-color": "#ffffff" },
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

function placeAoiClose(
  map: maplibregl.Map,
  aoi: AreaGeometry | null,
  markerRef: { current: maplibregl.Marker | null },
  onHide: () => void,
  language: "en" | "es",
) {
  if (!aoi) {
    markerRef.current?.remove();
    markerRef.current = null;
    return;
  }
  const corner = northeastCorner(geometryBBox(aoi));
  let marker = markerRef.current;
  const pixel = map.project(corner);
  const chrome = map.getContainer().closest("main")?.querySelector(".map-chrome")?.getBoundingClientRect();
  const chromeRight = chrome?.right ?? Math.min(416, map.getContainer().clientWidth - 8);
  const chromeBottom = chrome?.bottom ?? 240;
  const buttonHeight = 44;
  const overlapsChrome = pixel.x < chromeRight + 8 && pixel.y < chromeBottom + buttonHeight;
  const offset: [number, number] = overlapsChrome ? [8, chromeBottom - pixel.y + buttonHeight + 8] : [8, -8];
  if (!marker) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "aoi-close";
    button.textContent = "×";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onHide();
    });
    marker = new maplibregl.Marker({ element: button, anchor: "bottom-left", offset }).setLngLat(corner).addTo(map);
    markerRef.current = marker;
  } else {
    marker.setOffset(offset);
    marker.setLngLat(corner);
  }
  marker.getElement().setAttribute("aria-label", translate(language, "Hide area outline"));
}

function placeMeasureLabel(
  map: maplibregl.Map,
  point: [number, number] | null,
  label: string | null,
  markerRef: { current: maplibregl.Marker | null },
  onClear: () => void,
  language: "en" | "es",
) {
  if (!point || !label) {
    markerRef.current?.remove();
    markerRef.current = null;
    return;
  }
  let marker = markerRef.current;
  if (!marker) {
    const element = document.createElement("div");
    element.className = "measure-readout";
    const caption = document.createElement("span");
    const text = document.createElement("span");
    const close = document.createElement("button");
    close.type = "button";
    close.className = "measure-clear";
    close.textContent = "×";
    close.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClear();
    });
    caption.append(text, close);
    element.appendChild(caption);
    marker = new maplibregl.Marker({ element, anchor: "top", offset: [0, 10] }).setLngLat(point).addTo(map);
    markerRef.current = marker;
  } else {
    marker.setLngLat(point);
  }
  const element = marker.getElement();
  element.querySelector("button")?.setAttribute("aria-label", translate(language, "Clear"));
  const text = element.querySelector("span span");
  if (text) text.textContent = translate(language, label);
}

function placeLocationLabel(
  map: maplibregl.Map,
  point: [number, number] | null,
  label: string | null,
  markerRef: { current: maplibregl.Marker | null },
  language: "en" | "es",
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
  if (caption) caption.textContent = translate(language, label);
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

function applyBasemap(map: maplibregl.Map, id: BasemapId, after?: () => void) {
  const camera = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
  let settled = false;
  const done = () => {
    if (settled) return;
    settled = true;
    map.jumpTo({ center: camera.center, zoom: camera.zoom, bearing: camera.bearing, pitch: camera.pitch });
    after?.();
  };
  map.once("style.load", done);
  map.setStyle(BASEMAPS[id], {
    diff: false,
    transformStyle: (_previous, next) => styleKeepingCamera(next),
  });
}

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
