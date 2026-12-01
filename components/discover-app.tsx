"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast, Toaster } from "sonner";
import type { MapFootprint, MapHandle } from "@/components/map/MapCanvas";
import { previewFromResult } from "@/components/map/MapCanvas";
import { ResultsPanel } from "@/components/results-panel";
import { SearchBar } from "@/components/search-bar";
import { SourcesDialog } from "@/components/sources-dialog";
import { Toolbar } from "@/components/toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { CATALOG_BY_ID, HANDOFF_IDS, SEARCHABLE_IDS } from "@/lib/catalog";
import { pickTryCity, type TryCity } from "@/lib/cities";
import { buildCommercialCards, type PortalView } from "@/lib/commercial";
import { sceneAccountLink } from "@/lib/portals";
import { loadFavorites, storeFavorites } from "@/lib/favorites";
import { parseAreaFile } from "@/lib/files";
import { areaChipLabel, defaultDateRange, formatAreaKm2, formatPointLabel } from "@/lib/format";
import { AreaError, areaKm2, bboxPolygon, boxAround, centroid, geometryBBox, MAX_AREA_KM2, pointSearchGeometry, validateAndCleanGeometry } from "@/lib/geo";
import { requestDeviceLocation } from "@/lib/locate";
import { fullFileHref, nativeMapZoom } from "@/lib/tiles";
import { readShare, writeShare } from "@/lib/share";
import { withinCloudLimit } from "@/lib/view-results";
import type {
  AccessFilter,
  AreaGeometry,
  BasemapId,
  BBox,
  Favorite,
  ImageryResult,
  PlaceSuggestion,
  ResultSort,
  SearchMatch,
  SearchResponse,
  SourceStatus,
} from "@/lib/types";

const MapCanvas = dynamic(() => import("@/components/map/MapCanvas").then((mod) => mod.MapCanvas), { ssr: false });

const noTryCity = null as TryCity | null;
let chosenTryCity: TryCity | null = null;

function subscribeTryCity() {
  return () => {};
}

function readTryCity(): TryCity {
  chosenTryCity ??= pickTryCity();
  return chosenTryCity;
}

function useTryCity(): TryCity | null {
  return useSyncExternalStore(subscribeTryCity, readTryCity, () => noTryCity);
}

function readStartup() {
  const share = typeof window === "undefined" ? null : readShare(window.location.search);
  return {
    share,
    dates: share?.from && share.to ? { from: share.from, to: share.to } : defaultDateRange(),
    cloud: share?.cloud ?? 40,
    access: share?.access ?? "all",
    basemap: share?.basemap ?? "satellite",
    favorites: loadFavorites(),
  };
}

type Filters = {
  dates: { from: string; to: string };
  cloud: number;
  sources: string[];
};

export function DiscoverApp() {
  const tryCity = useTryCity();
  const [startup] = useState(readStartup);
  const mapRef = useRef<MapHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  const filtersRef = useRef<Filters>({ dates: startup.dates, cloud: startup.cloud, sources: SEARCHABLE_IDS });
  const loadedCloud = useRef(startup.cloud);
  const cloudTimer = useRef<number | null>(null);
  const cloudSearch = useRef(false);
  const viewPrefs = useRef<{ access: AccessFilter; basemap: BasemapId }>({
    access: startup.access,
    basemap: startup.basemap,
  });
  const pendingShare = useRef(startup.share);
  const mapReady = useRef(false);
  const consumedShare = useRef(false);
  const [geometry, setGeometry] = useState<AreaGeometry | null>(null);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<ImageryResult[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewHidden, setPreviewHidden] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [opacity, setOpacity] = useState(0.6);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<"results" | "favorites">("results");
  const [access, setAccess] = useState<AccessFilter>(startup.access);
  const [sort, setSort] = useState<ResultSort>("newest");
  const [searchKind, setSearchKind] = useState<SearchMatch>(startup.share?.match ?? "area");
  const [aoiHeld, setAoiHeld] = useState(() => startup.share?.point != null || startup.share?.match === "polygon");
  const searchKindRef = useRef<SearchMatch>(startup.share?.match ?? "area");
  const focusPoint = useRef<[number, number] | null>(startup.share?.point ?? null);
  const [sourceFocus, setSourceFocus] = useState<string | null>(null);
  const [dates, setDates] = useState(startup.dates);
  const [cloud, setCloud] = useState(startup.cloud);
  const [enabledSources, setEnabledSources] = useState<string[]>(SEARCHABLE_IDS);
  const [basemap, setBasemap] = useState<BasemapId>(startup.basemap);
  const [drawMode, setDrawMode] = useState(false);
  const [searchReset, setSearchReset] = useState(0);
  const [favorites, setFavorites] = useState<Favorite[]>(startup.favorites);
  const [view, setView] = useState<{ center: [number, number]; zoom: number; bounds: BBox }>({
    center: [0, 20],
    zoom: 1.6,
    bounds: [-180, -60, 180, 80],
  });
  const [showFootprints, setShowFootprints] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePath, setSharePath] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [copied, setCopied] = useState(false);
  const geometryRef = useRef(geometry);
  const selectedIdRef = useRef(selectedId);
  viewPrefs.current = { access, basemap };
  geometryRef.current = geometry;
  selectedIdRef.current = selectedId;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "+" || event.key === "=") mapRef.current?.zoomIn();
      else if (event.key === "-" || event.key === "_") mapRef.current?.zoomOut();
      else if (event.key === "Escape") setDrawMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => {
      if (cloudTimer.current != null) window.clearTimeout(cloudTimer.current);
    };
  }, []);

  function syncAddress(
    nextGeometry: AreaGeometry,
    item: string | null,
    camera?: { lng: number; lat: number; zoom: number },
  ) {
    const viewNow = mapRef.current?.getView();
    const untouched =
      !viewNow ||
      (Math.abs(viewNow.center[0]) < 1e-4 && Math.abs(viewNow.center[1] - 20) < 1e-4 && Math.abs(viewNow.zoom - 1.6) < 0.05);
    const center = camera && untouched ? ([camera.lng, camera.lat] as [number, number]) : viewNow?.center ?? centroid(nextGeometry);
    const written = writeShare({
      lat: center[1],
      lng: center[0],
      zoom: camera && untouched ? camera.zoom : viewNow?.zoom ?? camera?.zoom ?? 11,
      geometry: nextGeometry,
      match: searchKindRef.current,
      point: searchKindRef.current === "point" ? focusPoint.current : null,
      from: filtersRef.current.dates.from,
      to: filtersRef.current.dates.to,
      cloud: filtersRef.current.cloud,
      access: viewPrefs.current.access,
      item,
      basemap: viewPrefs.current.basemap,
    });
    window.history.replaceState(null, "", written.path);
  }

  function updateFilters(patch: Partial<Filters>) {
    filtersRef.current = { ...filtersRef.current, ...patch };
    if (patch.dates) setDates(patch.dates);
    if (patch.cloud != null) setCloud(patch.cloud);
    if (patch.sources) setEnabledSources(patch.sources);
  }

  function consumeShare() {
    if (consumedShare.current || !mapRef.current) return;
    const share = pendingShare.current;
    if (share?.geometrySimplified) toast("The shared polygon was shortened to its bounding box.");
    if (!share) {
      consumedShare.current = true;
      return;
    }
    consumedShare.current = true;
    const camera = { lng: share.lng, lat: share.lat, zoom: share.zoom };
    if (share.point || !share.geometry) {
      const lng = share.point?.[0] ?? share.lng;
      const lat = share.point?.[1] ?? share.lat;
      const geometry = pointSearchGeometry(lng, lat);
      setAoiHeld(true);
      rememberSearchKind("point", [lng, lat]);
      const label = formatPointLabel(lat, lng);
      setPlaceLabel(label);
      setGeometry(geometry);
      mapRef.current.showLocation(lng, lat, label);
      mapRef.current.fly(camera.lng, camera.lat, camera.zoom);
      void runSearch(geometry, share.item, false, camera);
      return;
    }
    setAoiHeld(share.match === "polygon");
    rememberSearchKind(share.match === "polygon" ? "polygon" : "area", null);
    setGeometry(share.geometry);
    mapRef.current.fly(camera.lng, camera.lat, camera.zoom);
    void runSearch(share.geometry, share.item, false, camera);
  }

  function rememberSearchKind(kind: SearchMatch, point: [number, number] | null) {
    searchKindRef.current = kind;
    focusPoint.current = point;
    setSearchKind(kind);
  }

  async function runSearch(
    nextGeometry: AreaGeometry,
    selectId?: string | null,
    merge = false,
    camera?: { lng: number; lat: number; zoom: number },
  ) {
    const id = ++requestId.current;
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setGeometry(nextGeometry);
    setStatus("loading");
    setError(null);
    setPanelMode("results");
    setPanelOpen(true);
    setPreviewFailed(false);
    if (!selectId) setSelectedId(null);
    const filters = filtersRef.current;
    if (filters.sources.length === 0) {
      setStatus("error");
      setError("Choose at least one catalog.");
      return;
    }
    try {
      const response = await fetch("/api/imagery/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          geometry: nextGeometry,
          from: filters.dates.from,
          to: filters.dates.to,
          cloudCoverMax: filters.cloud,
          sources: filters.sources,
          ...(searchKindRef.current === "point" && focusPoint.current
            ? { match: "point" as const, point: focusPoint.current }
            : searchKindRef.current === "polygon" || isTinyArea(nextGeometry)
              ? { match: "polygon" as const }
              : {}),
        }),
      });
      const body = (await response.json()) as SearchResponse & { error?: string };
      if (id !== requestId.current) return;
      if (!response.ok) throw new Error(body.error || "The imagery search failed.");
      setResults((current) => (merge ? mergeResults(current, body.results) : body.results));
      setSources(body.sources);
      setStatus("ready");
      loadedCloud.current = filters.cloud;
      cloudSearch.current = false;
      syncAddress(nextGeometry, selectId ?? null, camera);
      if (selectId) await revealItem(selectId, body.results);
    } catch (caught) {
      if (controller.signal.aborted || id !== requestId.current) return;
      cloudSearch.current = false;
      setStatus("error");
      setResults([]);
      setError(caught instanceof Error ? caught.message : "The imagery search failed.");
    }
  }

  async function revealItem(id: string, current: ImageryResult[]) {
    if (current.some((result) => result.id === id) || HANDOFF_IDS.includes(id)) {
      setSelectedId(id);
      setPreviewHidden(false);
      return;
    }
    const split = id.indexOf(":");
    if (split <= 0) return;
    const source = id.slice(0, split);
    const item = id.slice(split + 1);
    const response = await fetch(`/api/imagery/item?source=${encodeURIComponent(source)}&item=${encodeURIComponent(item)}`);
    if (!response.ok) {
      toast("The shared scene is not in these results.");
      return;
    }
    const body = (await response.json()) as { result: ImageryResult };
    setResults((existing) => [body.result, ...existing.filter((result) => result.id !== body.result.id)]);
    setSelectedId(body.result.id);
    setPreviewHidden(false);
  }

  function applyArea(next: AreaGeometry, label: string | null, note: string | null, kind: SearchMatch = "area") {
    const km2 = areaKm2(next);
    const searchKind = kind === "area" && km2 > 0 && km2 < 0.01 ? "polygon" : kind;
    mapRef.current?.hideLocation();
    rememberSearchKind(searchKind, null);
    setPlaceLabel(label);
    setNotice(note);
    setDrawMode(false);
    mapRef.current?.fit(geometryBBox(next), km2 < 0.01 ? 19 : km2 < 1 ? 17 : 15);
    void runSearch(next);
  }

  function choosePlace(place: PlaceSuggestion) {
    setAoiHeld(false);
    if (place.bbox) {
      try {
        const geometry = bboxPolygon(place.bbox);
        const km2 = areaKm2(geometry);
        if (km2 > 0 && km2 <= MAX_AREA_KM2) {
          applyArea(validateAndCleanGeometry(geometry), place.label, null, km2 < 0.01 ? "polygon" : "area");
          return;
        }
        applyArea(
          boxAround(place.lng, place.lat, 8),
          place.label,
          km2 > MAX_AREA_KM2
            ? `Showing an 8 km box around ${place.label}. The full place is too large to search at once.`
            : `Showing an 8 km box around ${place.label}. The place boundary is too small to search on its own.`,
        );
        return;
      } catch {
        // Use a box around the point when the boundary cannot be searched.
      }
    }
    applyArea(boxAround(place.lng, place.lat, 8), place.label, `Showing an 8 km box around ${place.label}.`);
  }

  function searchPoint(lat: number, lng: number) {
    const geometry = pointSearchGeometry(lng, lat);
    const label = formatPointLabel(lat, lng);
    setAoiHeld(true);
    rememberSearchKind("point", [lng, lat]);
    setPlaceLabel(label);
    setNotice(null);
    setDrawMode(false);
    mapRef.current?.showLocation(lng, lat, label);
    mapRef.current?.fit(geometryBBox(geometry));
    void runSearch(geometry);
  }

  function chooseCoordinate(lat: number, lng: number) {
    searchPoint(lat, lng);
  }

  async function chooseFile(file: File) {
    try {
      const parsed = await parseAreaFile(file);
      setAoiHeld(true);
      applyArea(parsed.geometry, parsed.name ?? file.name, parsed.warning, "polygon");
    } catch (caught) {
      toast.error(caught instanceof AreaError ? caught.message : "The file could not be read.");
    }
  }

  function locate() {
    requestDeviceLocation(
      (point) => {
        searchPoint(point.lat, point.lng);
      },
      (message) => toast.error(message, { duration: 14_000 }),
    );
  }

  function clearSearch() {
    setAoiHeld(false);
    rememberSearchKind("area", null);
    setGeometry(null);
    mapRef.current?.hideLocation();
    setPlaceLabel(null);
    setNotice(null);
    setResults([]);
    setSelectedId(null);
    setStatus("idle");
    setPanelOpen(false);
    setSearchReset((value) => value + 1);
  }

  function searchView() {
    const bounds = mapRef.current?.getView().bounds ?? view.bounds;
    try {
      const geometry = bboxPolygon(bounds);
      if (areaKm2(geometry) > MAX_AREA_KM2) {
        toast("Zoom in. Searches are limited to about 200 by 200 km.");
        return;
      }
      setAoiHeld(true);
      applyArea(geometry, "Map view", null);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "This view cannot be searched.");
    }
  }

  function rerun(patch: Partial<Filters>) {
    updateFilters(patch);
    if (geometry) void runSearch(geometry, selectedId);
  }

  function adjustCloud(value: number, immediate: boolean) {
    updateFilters({ cloud: value });
    if (cloudTimer.current != null) window.clearTimeout(cloudTimer.current);
    const area = geometry;
    if (!area || value <= loadedCloud.current) {
      if (cloudSearch.current) {
        searchAbort.current?.abort();
        cloudSearch.current = false;
        setStatus((current) => (current === "loading" ? "ready" : current));
      }
      return;
    }
    const start = () => {
      const area = geometryRef.current;
      if (!area || filtersRef.current.cloud <= loadedCloud.current) return;
      cloudSearch.current = true;
      void runSearch(area, selectedIdRef.current, true);
    };
    if (immediate) start();
    else cloudTimer.current = window.setTimeout(start, 250);
  }

  function toggleSource(id: string) {
    const sources = filtersRef.current.sources.includes(id)
      ? filtersRef.current.sources.filter((source) => source !== id)
      : [...filtersRef.current.sources, id];
    rerun({ sources });
  }

  function remember(next: Favorite[]) {
    setFavorites(next);
    const message = storeFavorites(next);
    if (message) toast.error(message);
  }

  function saveResult(result: ImageryResult) {
    const existing = favorites.find((favorite) => favorite.result?.id === result.id);
    if (existing) {
      remember(favorites.filter((favorite) => favorite.id !== existing.id));
      return;
    }
    const viewNow = mapRef.current?.getView();
    remember([
      {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        kind: "imagery",
        title: result.catalogLink ? result.providerName : result.sourceName,
        subtitle: result.catalogLink ? "Provider link" : `${result.acquiredLabel} · ${result.resolutionLabel}`,
        center: viewNow?.center ?? (geometry ? centroid(geometry) : view.center),
        zoom: viewNow?.zoom ?? view.zoom,
        geometry,
        result,
      },
      ...favorites,
    ]);
    toast("Scene saved in this browser.");
  }

  function saveArea() {
    if (!geometry) return;
    const key = geometryKey(geometry);
    const existing = favorites.find((favorite) => favorite.kind !== "imagery" && geometryKey(favorite.geometry) === key);
    if (existing) {
      remember(favorites.filter((favorite) => favorite.id !== existing.id));
      return;
    }
    const viewNow = mapRef.current?.getView();
    remember([
      {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        kind: placeLabel ? "place" : "area",
        title: placeLabel ?? "Saved area",
        subtitle: formatAreaKm2(areaKm2(geometry)),
        center: viewNow?.center ?? centroid(geometry),
        zoom: viewNow?.zoom ?? 11,
        geometry,
        result: null,
      },
      ...favorites,
    ]);
    toast("Area saved in this browser.");
  }

  function restoreFavorite(favorite: Favorite) {
    setPanelMode("results");
    if (favorite.geometry) {
      setAoiHeld(true);
      setPlaceLabel(favorite.title);
      mapRef.current?.fit(geometryBBox(favorite.geometry));
      void runSearch(favorite.geometry, favorite.result?.id ?? null);
      return;
    }
    mapRef.current?.fly(favorite.center[0], favorite.center[1], favorite.zoom);
    if (favorite.result) {
      setResults((current) => [favorite.result as ImageryResult, ...current.filter((result) => result.id !== favorite.result?.id)]);
      setSelectedId(favorite.result.id);
      setPanelOpen(true);
    }
  }

  function openShare() {
    const viewNow = mapRef.current?.getView() ?? view;
    const selected = findSelected(results, {
      center: geometry ? centroid(geometry) : viewNow.center,
      zoom: viewNow.zoom,
      geometry,
      from: dates.from,
      to: dates.to,
    }, selectedId);
    const written = writeShare({
      lat: viewNow.center[1],
      lng: viewNow.center[0],
      zoom: viewNow.zoom,
      geometry,
      from: dates.from,
      to: dates.to,
      cloud,
      access,
      item: selectedId,
      basemap,
    });
    const note = selected?.shareAccessNote ?? "This link opens the current map view in Nadir and searches the public catalogs again. It does not sign anyone into a provider.";
    const extra = written.geometrySimplified ? " The polygon was too long, so the link uses its bounding box." : "";
    setSharePath(written.path);
    setShareNote(note + extra);
    setCopied(false);
    setShareOpen(true);
    window.history.replaceState(null, "", written.path);
  }

  async function copyShare() {
    const url = `${window.location.origin}${sharePath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error("Copy failed. Select the link and copy it manually.");
    }
  }

  const portalView: PortalView = {
    center: geometry ? centroid(geometry) : view.center,
    zoom: view.zoom,
    geometry,
    from: dates.from,
    to: dates.to,
  };
  const selectedCandidate = findSelected(results, portalView, selectedId);
  const selected = selectedCandidate && withinCloudLimit(selectedCandidate, cloud) ? selectedCandidate : null;
  const downloadHref = selected ? fullFileHref(selected.assets) : null;
  const accountLink = selected ? sceneAccountLink(selected) : null;
  const preview = !previewHidden && selected && !previewFailed ? previewFromResult(selected.preview, selected.bbox) : null;
  const footprints: MapFootprint[] = results
    .filter((result) => result.footprint && withinCloudLimit(result, cloud))
    .map((result) => ({
      id: result.id,
      sourceId: result.sourceId,
      geometry: result.footprint as AreaGeometry,
      selected: result.id === selectedId,
    }));
  const viewGeometry = bboxPolygon(clampBounds(view.bounds));
  const viewTooBig = safeArea(viewGeometry) > MAX_AREA_KM2;
  const areaSaved = geometry != null && favorites.some((favorite) => favorite.kind !== "imagery" && geometryKey(favorite.geometry) === geometryKey(geometry));

  return (
    <TooltipProvider>
      <main
        className="relative h-dvh w-full overflow-hidden"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file) void chooseFile(file);
        }}
      >
        <MapCanvas
          ref={mapRef}
          basemap={basemap}
          aoi={geometry}
          footprints={footprints}
          showFootprints={showFootprints}
          preview={preview}
          opacity={opacity}
          drawMode={drawMode}
          sheetOpen={panelOpen}
          onDraw={(next) => {
            try {
              setAoiHeld(true);
              applyArea(next, "Drawn area", null, "polygon");
            } catch (caught) {
              toast.error(caught instanceof Error ? caught.message : "That rectangle cannot be searched.");
              setDrawMode(false);
            }
          }}
          onView={setView}
          onReady={() => {
            mapReady.current = true;
            consumeShare();
          }}
          onPreviewError={() => setPreviewFailed(true)}
        />
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex w-[min(400px,calc(100vw-1.5rem))] flex-col items-start gap-2">
          <div className="pointer-events-auto w-full">
            <SearchBar inputRef={searchRef} resetKey={searchReset} onPlace={choosePlace} onCoordinate={chooseCoordinate} />
          </div>
          <Toolbar
            basemap={basemap}
            drawMode={drawMode}
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
            onLocate={locate}
            onBasemap={setBasemap}
            onToggleDraw={() => setDrawMode((value) => !value)}
            onFile={(file) => void chooseFile(file)}
            onCoordinates={chooseCoordinate}
            onFavorites={() => {
              setPanelMode("favorites");
              setPanelOpen(true);
            }}
            onShare={openShare}
          />
          <button
            type="button"
            className="glass pointer-events-auto h-9 max-w-full rounded-full px-3 text-sm font-medium leading-none"
            disabled={!drawMode && status === "loading"}
            onClick={drawMode ? () => setDrawMode(false) : searchView}
          >
            {drawMode ? "Drag a rectangle, or click points and click the start to close. Esc cancels." : status === "loading" ? "Searching catalogs…" : viewTooBig ? "Zoom in to search this view" : "Search this area"}
          </button>
          {geometry ? (
            <div className="glass pointer-events-auto flex max-w-full items-baseline gap-3 rounded-full px-3 py-2 text-sm leading-none">
              <span className="min-w-0 truncate text-sm leading-none">
                {areaChipLabel(searchKind, placeLabel, formatAreaKm2(areaKm2(geometry)))}
              </span>
              <button type="button" className="shrink-0 bg-transparent p-0 text-sm font-medium leading-none text-blue" onClick={saveArea}>{areaSaved ? "Saved" : "Save"}</button>
              <button
                type="button"
                className="shrink-0 bg-transparent p-0 text-sm leading-none text-muted"
                onClick={clearSearch}
                aria-label="Clear area"
              >
                Clear
              </button>
            </div>
          ) : null}
          {notice ? <p className="glass pointer-events-auto rounded-2xl px-3 py-2 text-xs leading-5">{notice}</p> : null}
          {status === "idle" && !panelOpen ? (
            <section className="glass pointer-events-auto w-full rounded-3xl p-4">
              <h1 className="text-[17px] font-semibold tracking-tight">Find imagery for a place</h1>
              <p className="mt-1 text-sm text-muted">Search a place, coordinates, a box, or a boundary.</p>
              <div className="mt-3 flex gap-2">
                {tryCity ? (
                  <button
                    type="button"
                    className="h-9 rounded-full bg-blue px-3 text-sm font-medium text-white"
                    onClick={() => {
                      setAoiHeld(false);
                      applyArea(boxAround(tryCity.lng, tryCity.lat, 8), tryCity.name, null);
                    }}
                  >
                    Try {tryCity.name}
                  </button>
                ) : null}
                <button type="button" className="h-9 rounded-full bg-black/5 px-3 text-sm font-medium" onClick={() => setSourcesOpen(true)}>
                  About
                </button>
              </div>
            </section>
          ) : null}
        </div>
        {selected ? (
          <div className={`pointer-events-none absolute z-20 justify-center ${panelOpen ? "bottom-6 left-24 right-[424px] hidden md:flex" : "right-3 bottom-6 left-3 flex md:left-24"}`}>
            <div className="glass pointer-events-auto w-full max-w-[420px] rounded-3xl px-4 py-3">
              <div className="flex items-baseline gap-3">
                <p className="text-2xl font-semibold tracking-tight">{selected.resolutionLabel}</p>
                <p className="min-w-0 truncate text-sm text-muted">
                  {CATALOG_BY_ID[selected.sourceId]?.label ?? selected.sourceName}
                  {selected.acquiredLabel ? ` · ${shortDate(selected.acquiredLabel)}` : ""}
                </p>
              </div>
              {preview ? (
                <label className="mt-2 block text-xs text-muted">
                  Opacity
                  <Slider thumbLabel="Opacity" value={[Math.round(opacity * 100)]} min={20} max={100} step={5} onValueChange={(value) => setOpacity((value[0] ?? 60) / 100)} />
                </label>
              ) : null}
              <div className="mt-3 grid grid-cols-3 items-baseline text-sm font-medium leading-none">
                <button type="button" className="justify-self-start bg-transparent p-0 text-sm font-medium leading-none text-blue" onClick={() => setPreviewHidden((value) => !value)}>
                  {previewHidden ? "Show" : "Hide"}
                </button>
                {downloadHref ? (
                  <a className="justify-self-center text-sm font-medium leading-none text-blue" href={downloadHref} download>
                    Download
                  </a>
                ) : <span />}
                {accountLink ? (
                  <a className="justify-self-end text-sm font-medium leading-none text-blue" href={accountLink.href} target="_blank" rel="noreferrer">
                    {accountLink.label}
                  </a>
                ) : <span />}
              </div>
            </div>
          </div>
        ) : null}
        {panelOpen ? (
          <div className="absolute inset-x-3 bottom-3 z-30 md:inset-y-3 md:right-3 md:left-auto">
            <ResultsPanel
              mode={panelMode}
              status={status}
              error={error}
              results={results}
              sources={sources}
              selectedId={selectedId}
              access={access}
              sort={sort}
              sourceFocus={sourceFocus}
              dates={dates}
              cloud={cloud}
              enabledSources={enabledSources}
              showFootprints={showFootprints}
              favorites={favorites}
              areaLabel={placeLabel}
              center={portalView.center}
              zoom={view.zoom}
              geometry={geometry}
              pointSearch={searchKind === "point"}
              onClose={() => setPanelOpen(false)}
              onSelect={(id) => {
                setSelectedId(id);
                setPreviewHidden(false);
                setPreviewFailed(false);
                if (aoiHeld) return;
                const result = results.find((item) => item.id === id);
                if (result?.bbox) {
                  const latitude = (result.bbox[1] + result.bbox[3]) / 2;
                  mapRef.current?.fit(result.bbox, nativeMapZoom(result.resolutionMeters, latitude));
                }
              }}
              onAccess={setAccess}
              onSort={setSort}
              onSourceFocus={setSourceFocus}
              onDates={(next) => rerun({ dates: next })}
              onCloud={adjustCloud}
              onToggleSource={toggleSource}
              onToggleFootprints={() => setShowFootprints((value) => !value)}
              onSaveResult={saveResult}
              onSaveArea={saveArea}
              onRemoveFavorite={(id) => remember(favorites.filter((favorite) => favorite.id !== id))}
              onRestoreFavorite={restoreFavorite}
              onOpenSources={() => setSourcesOpen(true)}
              areaSaved={areaSaved}
            />
          </div>
        ) : results.length > 0 ? (
          <button type="button" className="glass absolute bottom-6 left-3 z-20 h-9 rounded-full px-3 text-sm font-medium md:left-auto md:right-3" onClick={() => { setPanelMode("results"); setPanelOpen(true); }}>
            {results.length} scenes
          </button>
        ) : null}
        <SourcesDialog open={sourcesOpen} onOpenChange={setSourcesOpen} />
        <Dialog open={shareOpen} onOpenChange={setShareOpen}>
          <DialogContent>
            <DialogTitle>Share this view</DialogTitle>
            <DialogDescription>{shareNote}</DialogDescription>
            <input readOnly value={typeof window === "undefined" ? sharePath : `${window.location.origin}${sharePath}`} className="mt-4 h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm" />
            <button type="button" className="mt-3 h-10 w-full rounded-full bg-blue text-sm font-medium text-white" onClick={() => void copyShare()}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </DialogContent>
        </Dialog>
        <Toaster theme="light" position="top-center" />
      </main>
    </TooltipProvider>
  );
}

function isTinyArea(geometry: AreaGeometry): boolean {
  const km2 = areaKm2(geometry);
  return km2 > 0 && km2 < 0.01;
}

function mergeResults(current: ImageryResult[], incoming: ImageryResult[]): ImageryResult[] {
  const merged = new Map(current.map((result) => [result.id, result]));
  for (const result of incoming) merged.set(result.id, result);
  return [...merged.values()];
}

function shortDate(label: string): string {
  const parts = label.split(", ");
  if (parts.length >= 2 && parts[0] && parts[1]) return `${parts[0]}, ${parts[1]}`;
  return label;
}

function findSelected(results: ImageryResult[], view: PortalView, id: string | null): ImageryResult | null {
  if (!id) return null;
  return results.find((result) => result.id === id) ?? buildCommercialCards(view).find((result) => result.id === id) ?? null;
}

function geometryKey(geometry: AreaGeometry | null): string {
  if (!geometry) return "";
  return geometryBBox(geometry).map((value) => value.toFixed(4)).join(",");
}

function clampBounds(bounds: BBox): BBox {
  return [
    Math.max(-180, bounds[0]),
    Math.max(-85, bounds[1]),
    Math.min(180, bounds[2]),
    Math.min(85, bounds[3]),
  ];
}

function safeArea(geometry: AreaGeometry): number {
  try {
    return areaKm2(geometry);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
