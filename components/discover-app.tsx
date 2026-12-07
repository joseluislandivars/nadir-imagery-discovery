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
import { useDocumentLanguage, useFill, useLocale, useT } from "@/components/locale";
import { shownAcquired } from "@/lib/i18n";
import { NDVI_ENABLED, supportsNdvi } from "@/lib/ndvi";
import { isCountNote, pageContinues, sourceCountNote } from "@/lib/search-page";
import { Slider } from "@/components/ui/slider";
import { nextAoiShown } from "@/lib/aoi-view";
import { AOI_CLEAR_SOURCES } from "@/lib/analysis";
import { CATALOG_BY_ID, HANDOFF_IDS, SEARCHABLE_IDS } from "@/lib/catalog";
import { pickTryCity, type TryCity } from "@/lib/cities";
import { buildCommercialCards, type PortalView } from "@/lib/commercial";
import { sceneAccountLink } from "@/lib/portals";
import { assessDateRange, sceneInDateRange, uploadRejectionClearsOutline } from "@/lib/dates";
import { areaFavoriteTitle, loadFavorites, sceneFavoriteTitle, storeFavorites } from "@/lib/favorites";
import { parseAreaFile } from "@/lib/files";
import { defaultDateRange, formatAreaKm2, formatPointLabel } from "@/lib/format";
import { AreaError, aoiCacheKey, areaKm2, bboxPolygon, boxAround, centroid, geometryBBox, MAX_AREA_KM2, pointSearchGeometry, validateAndCleanGeometry } from "@/lib/geo";
import { requestDeviceLocation } from "@/lib/locate";
import { WEATHER_DOWNLOADS, showWeatherButton } from "@/lib/era5";
import { measureAfterContextMenu, measureAnchor, measureFeatures, measureLabel, type AreaUnit, type DistanceUnit, type LngLat, type MeasureMode } from "@/lib/measure";
import { areaAttributes, geometryFile, measurementFeature, type ExportFeature } from "@/lib/geometry-export";
import { aoiExceedsUpscale, upscaleRequestOpen } from "@/lib/upscale";
import { sceneSelectionFit, withStretchBBox } from "@/lib/tiles";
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
    sort: share?.sort ?? "newest",
    favorites: loadFavorites(),
  };
}

type Filters = {
  dates: { from: string; to: string };
  cloud: number;
  sources: string[];
};

export function DiscoverApp() {
  const t = useT();
  const fill = useFill();
  const locale = useLocale();
  useDocumentLanguage();
  const tryCity = useTryCity();
  const [startup] = useState(readStartup);
  const mapRef = useRef<MapHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  const moreAbort = useRef<AbortController | null>(null);
  const filtersRef = useRef<Filters>({ dates: startup.dates, cloud: startup.cloud, sources: SEARCHABLE_IDS });
  const loadedCloud = useRef(startup.cloud);
  const cloudTimer = useRef<number | null>(null);
  const cloudSearch = useRef(false);
  const viewPrefs = useRef<{ access: AccessFilter; basemap: BasemapId; sort: ResultSort }>({
    access: startup.access,
    basemap: startup.basemap,
    sort: startup.sort,
  });
  const pendingShare = useRef(startup.share);
  const mapReady = useRef(false);
  const consumedShare = useRef(false);
  const [geometry, setGeometry] = useState<AreaGeometry | null>(null);
  const [located, setLocated] = useState<{ lat: number; lon: number } | null>(null);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [weatherReady, setWeatherReady] = useState({ nldas: false, era5: false });
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<ImageryResult[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [previewHidden, setPreviewHidden] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [opacity, setOpacity] = useState(0.6);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<"results" | "favorites">("results");
  const [access, setAccess] = useState<AccessFilter>(startup.access);
  const [sort, setSort] = useState<ResultSort>(startup.sort);
  const [ndvi, setNdvi] = useState(false);
  const [loadingMore, setLoadingMore] = useState<string | null>(null);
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
  const [aoiShown, setAoiShown] = useState(true);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [measureMode, setMeasureMode] = useState<MeasureMode>("distance");
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("m");
  const [areaUnit, setAreaUnit] = useState<AreaUnit>("m2");
  const [measurePoints, setMeasurePoints] = useState<LngLat[]>([]);
  const [measureCursor, setMeasureCursor] = useState<LngLat | null>(null);
  const [measureFinished, setMeasureFinished] = useState(false);
  const [stats, setStats] = useState<Record<string, { clear: number | null; cloud: number | null }>>({});
  const [upscalingId, setUpscalingId] = useState<string | null>(null);
  const [upscaleNote, setUpscaleNote] = useState<{ id: string; text: string } | null>(null);
  const upscaleAbort = useRef<AbortController | null>(null);
  const measureLive = useRef({ open: false, mode: "distance" as MeasureMode, points: [] as LngLat[], finished: false });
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
  const [shareSimplified, setShareSimplified] = useState(false);
  const [copied, setCopied] = useState(false);
  const geometryRef = useRef(geometry);
  const selectedIdRef = useRef(selectedId);
  viewPrefs.current = { access, basemap, sort };
  const statsRef = useRef(stats);
  geometryRef.current = geometry;
  selectedIdRef.current = selectedId;
  statsRef.current = stats;
  measureLive.current = { open: measureOpen, mode: measureMode, points: measurePoints, finished: measureFinished };

  useEffect(() => {
    let cancel = false;
    void fetch("/api/weather?available=1")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { nldas?: boolean; era5?: boolean } | null) => {
        if (!cancel && body) setWeatherReady({ nldas: body.nldas === true, era5: body.era5 === true });
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "+" || event.key === "=") mapRef.current?.zoomIn();
      else if (event.key === "-" || event.key === "_") mapRef.current?.zoomOut();
      else if (event.key === "Escape") {
        setDrawMode(false);
        setMeasureOpen(false);
        setMeasurePoints([]);
        setMeasureCursor(null);
        setMeasureFinished(false);
      } else if (event.key === "Enter" && measureLive.current.open) {
        const { mode, points } = measureLive.current;
        if ((mode === "distance" && points.length >= 2) || (mode === "area" && points.length >= 3)) {
          event.preventDefault();
          setMeasureFinished(true);
          setMeasureCursor(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => {
      if (cloudTimer.current != null) window.clearTimeout(cloudTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!geometry) return;
    const key = aoiCacheKey(geometry);
    const pending = results
      .filter((result) => AOI_CLEAR_SOURCES.has(result.sourceId) && statsRef.current[`${result.id}|${key}`] == null)
      .slice(0, 24);
    if (pending.length === 0) return;
    const controller = new AbortController();
    let cancelled = false;
    const queue = pending.slice();
    const worker = async () => {
      while (queue.length > 0 && !cancelled) {
        const result = queue.shift();
        if (!result) return;
        let clear: number | null = null;
        let cloud: number | null = null;
        try {
          const response = await fetch("/api/imagery/aoi", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({ source: result.sourceId, item: result.itemId, geometry }),
          });
          if (response.ok) {
            const body = (await response.json()) as { clear?: number | null; cloud?: number | null };
            clear = typeof body.clear === "number" ? body.clear : null;
            cloud = typeof body.cloud === "number" ? body.cloud : null;
          }
        } catch {
          clear = null;
          cloud = null;
        }
        if (cancelled) return;
        setStats((current) => ({ ...current, [`${result.id}|${key}`]: { clear, cloud } }));
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]);
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [geometry, results]);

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
      sort: viewPrefs.current.sort,
    });
    window.history.replaceState(null, "", written.path);
  }

  function replaceAddress(nextGeometry: AreaGeometry | null) {
    const viewNow = mapRef.current?.getView();
    const written = writeShare({
      lat: viewNow?.center[1] ?? view.center[1],
      lng: viewNow?.center[0] ?? view.center[0],
      zoom: viewNow?.zoom ?? view.zoom,
      geometry: nextGeometry,
      match: nextGeometry ? searchKindRef.current : null,
      point: nextGeometry && searchKindRef.current === "point" ? focusPoint.current : null,
      from: filtersRef.current.dates.from,
      to: filtersRef.current.dates.to,
      cloud: filtersRef.current.cloud,
      access: viewPrefs.current.access,
      item: nextGeometry ? selectedIdRef.current : null,
      basemap: viewPrefs.current.basemap,
      sort: viewPrefs.current.sort,
    });
    window.history.replaceState(null, "", written.path);
  }

  function updateFilters(patch: Partial<Filters>) {
    filtersRef.current = { ...filtersRef.current, ...patch };
    if (patch.dates) setDates(patch.dates);
    if (patch.cloud != null) setCloud(patch.cloud);
    if (patch.sources != null) setEnabledSources(patch.sources);
  }

  function consumeShare() {
    if (consumedShare.current || !mapRef.current) return;
    const share = pendingShare.current;
    if (share?.geometrySimplified) toast(t("The shared polygon was shortened to its bounding box."));
    if (!share) {
      consumedShare.current = true;
      return;
    }
    consumedShare.current = true;
    const camera = { lng: share.lng, lat: share.lat, zoom: share.zoom };
    if (share.point && share.geometry) {
      const [lng, lat] = share.point;
      setAoiHeld(true);
      rememberSearchKind(share.match === "polygon" ? "polygon" : "point", share.point);
      const label = formatPointLabel(lat, lng);
      setPlaceLabel(label);
      setGeometry(share.geometry);
      mapRef.current.showLocation(lng, lat, label);
      mapRef.current.fly(camera.lng, camera.lat, camera.zoom);
      void runSearch(share.geometry, share.item, false, camera);
      return;
    }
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
    moreAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setGeometry(nextGeometry);
    setAoiShown(nextAoiShown("search"));
    setStatus("loading");
    setError(null);
    setPanelMode("results");
    setPanelOpen(true);
    setPreviewFailed(false);
    if (!selectId) {
      setSelectedId(null);
      setDetailOpen(false);
    }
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
          sort: viewPrefs.current.sort,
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
      const incoming = resultsInRange(body.results, filters.dates);
      setResults((current) => (merge ? mergeResults(resultsInRange(current, filters.dates), incoming) : incoming));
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
    const dates = filtersRef.current.dates;
    const known = current.find((result) => result.id === id);
    if (known && !sceneInDateRange(known, dates.from, dates.to)) {
      dropOutsideScene();
      return;
    }
    if (known || HANDOFF_IDS.includes(id)) {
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
      toast(t("The shared scene is not in these results."));
      return;
    }
    const body = (await response.json()) as { result: ImageryResult };
    if (!sceneInDateRange(body.result, dates.from, dates.to)) {
      dropOutsideScene();
      return;
    }
    setResults((existing) => [body.result, ...resultsInRange(existing, dates).filter((result) => result.id !== body.result.id)]);
    setSelectedId(body.result.id);
    setPreviewHidden(false);
  }

  function dropOutsideScene() {
    setSelectedId(null);
    setDetailOpen(false);
    setPreviewHidden(true);
    const area = geometryRef.current;
    if (area) syncAddress(area, null);
  }

  function applyArea(next: AreaGeometry, label: string | null, note: string | null, kind: SearchMatch = "area") {
    const km2 = areaKm2(next);
    const searchKind = kind === "area" && km2 > 0 && km2 < 0.01 ? "polygon" : kind;
    mapRef.current?.hideLocation();
    rememberSearchKind(searchKind, null);
    setPlaceLabel(label);
    setNotice(note);
    setDrawMode(false);
    setAoiShown(nextAoiShown("search"));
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
    setAoiShown(nextAoiShown("search"));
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
      const message = caught instanceof AreaError ? caught.message : "The file could not be read.";
      if (caught instanceof AreaError && uploadRejectionClearsOutline(message)) {
        setAoiHeld(false);
        setGeometry(null);
        setLocated(null);
        mapRef.current?.hideLocation();
        setAoiShown(nextAoiShown("clear"));
        replaceAddress(null);
      }
      toast.error(t(message));
    }
  }

  function locate() {
    requestDeviceLocation(
      (point) => {
        setLocated({ lat: point.lat, lon: point.lng });
        mapRef.current?.showLocation(point.lng, point.lat);
        mapRef.current?.fly(point.lng, point.lat, 15);
      },
      (message) => toast.error(t(message), { duration: 14_000 }),
    );
  }

  function clearSearch() {
    setAoiHeld(false);
    rememberSearchKind("area", null);
    setGeometry(null);
    setLocated(null);
    mapRef.current?.hideLocation();
    setPlaceLabel(null);
    setNotice(null);
    setResults([]);
    setSelectedId(null);
    setDetailOpen(false);
    setStatus("idle");
    setPanelOpen(false);
    setSearchReset((value) => value + 1);
    setAoiShown(nextAoiShown("clear"));
    setStats({});
    upscaleAbort.current?.abort();
    upscaleAbort.current = null;
    setUpscalingId(null);
    setUpscaleNote(null);
    setNdvi(false);
    clearMeasure();
    replaceAddress(null);
  }

  function chooseScene(id: string, detail: boolean) {
    if (!detail && id === selectedId) {
      setSelectedId(null);
      setDetailOpen(false);
      setNdvi(false);
      return;
    }
    setSelectedId(id);
    setDetailOpen(detail);
    setPreviewHidden(false);
    setPreviewFailed(false);
    const result = results.find((item) => item.id === id);
    if (!result?.bbox) return;
    const latitude = (result.bbox[1] + result.bbox[3]) / 2;
    const viewNow = mapRef.current?.getView();
    const zoom = viewNow ? sceneSelectionFit(result.bbox, viewNow.bounds, result.resolutionMeters, latitude) : null;
    if (zoom != null) mapRef.current?.fit(result.bbox, zoom);
  }

  function changeSort(value: ResultSort) {
    setSort(value);
    viewPrefs.current = { ...viewPrefs.current, sort: value };
    setSources((rows) =>
      rows.map((row) => {
        const partial = row.matched != null && row.returned < row.matched && isCountNote(row.message);
        return { ...row, token: null, nextPage: partial ? 1 : null, more: partial };
      }),
    );
    if (geometry) syncAddress(geometry, selectedIdRef.current);
  }

  async function showMore(sourceId: string) {
    const current = sources.find((source) => source.id === sourceId);
    const area = geometryRef.current;
    if (!current?.more || !area || loadingMore) return;
    moreAbort.current?.abort();
    const controller = new AbortController();
    moreAbort.current = controller;
    setLoadingMore(sourceId);
    const sameSort = true;
    try {
      const response = await fetch("/api/imagery/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          geometry: area,
          from: filtersRef.current.dates.from,
          to: filtersRef.current.dates.to,
          cloudCoverMax: filtersRef.current.cloud,
          sources: [sourceId],
          sort: viewPrefs.current.sort,
          ...(sameSort && current.token ? { token: current.token } : {}),
          ...(sameSort && current.nextPage ? { page: current.nextPage } : {}),
          ...(searchKindRef.current === "point" && focusPoint.current
            ? { match: "point" as const, point: focusPoint.current }
            : searchKindRef.current === "polygon" || isTinyArea(area)
              ? { match: "polygon" as const }
              : {}),
        }),
      });
      const body = (await response.json()) as SearchResponse & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(body.error || "The imagery search failed.");
      const incoming = body.sources.find((source) => source.id === sourceId);
      setResults((existing) => {
        const merged = resultsInRange(mergeResults(existing, body.results), filtersRef.current.dates);
        const shown = merged.filter((result) => result.sourceId === sourceId && !result.catalogLink).length;
        const matched = incoming?.matched ?? current.matched;
        const cursor = { token: incoming?.token ?? null, page: incoming?.nextPage ?? null };
        const more = pageContinues(cursor, shown, matched);
        const cloudLimited = AOI_CLEAR_SOURCES.has(sourceId) && (filtersRef.current.cloud ?? 100) < 100;
        const message = matched != null && shown < matched ? sourceCountNote(shown, matched, cloudLimited, !more) : null;
        setSources((rows) =>
          rows.map((row) =>
            row.id === sourceId
              ? { ...row, matched, returned: shown, message, more, token: more ? cursor.token : null, nextPage: more ? cursor.page : null }
              : row,
          ),
        );
        return merged;
      });
    } catch (caught) {
      if (controller.signal.aborted) return;
      toast.error(t(caught instanceof Error ? caught.message : "The imagery search failed."));
    } finally {
      if (!controller.signal.aborted) setLoadingMore(null);
    }
  }

  async function startUpscale(result: ImageryResult) {
    if (aoiExceedsUpscale(geometryRef.current ? geometryBBox(geometryRef.current) : null, result.resolutionMeters)) {
      setUpscaleNote({ id: result.id, text: "Area too large for 4×. Draw a smaller area." });
      return;
    }
    upscaleAbort.current?.abort();
    const controller = new AbortController();
    upscaleAbort.current = controller;
    setUpscalingId(result.id);
    setUpscaleNote({ id: result.id, text: "Creating 4× file…" });
    try {
      const response = await fetch("/api/imagery/upscale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ source: result.sourceId, item: result.itemId, geometry: geometryRef.current }),
      });
      if (response.status === 413) {
        setUpscaleNote({ id: result.id, text: "Area too large for 4×. Draw a smaller area." });
        return;
      }
      if (!response.ok) {
        setUpscaleNote({ id: result.id, text: "Couldn't create the 4× file." });
        return;
      }
      if (!upscaleRequestOpen(upscaleAbort.current?.signal ?? null, controller.signal)) return;
      const blob = await response.blob();
      if (!upscaleRequestOpen(upscaleAbort.current?.signal ?? null, controller.signal)) return;
      setUpscaleNote(null);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
      link.href = url;
      link.download = match?.[1] || "scene-x4.tif";
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setUpscaleNote({ id: result.id, text: "Couldn't create the 4× file." });
    } finally {
      if (upscaleAbort.current === controller) {
        upscaleAbort.current = null;
        setUpscalingId(null);
      }
    }
  }

  async function downloadWeather(point: { lat: number; lon: number }) {
    if (weatherBusy) return;
    setWeatherBusy(true);
    try {
      const response = await fetch(`/api/weather?lat=${encodeURIComponent(String(point.lat))}&lon=${encodeURIComponent(String(point.lon))}`);
      if (!response.ok) {
        let message = "That download is not available.";
        try {
          const body = (await response.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          message = "That download is not available.";
        }
        toast.error(t(message));
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
      link.href = url;
      link.download = match?.[1] || "nadir_weather.wea";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("That download is not available."));
    } finally {
      setWeatherBusy(false);
    }
  }

  function searchView() {
    const bounds = mapRef.current?.getView().bounds ?? view.bounds;
    try {
      const geometry = bboxPolygon(bounds);
      if (areaKm2(geometry) > MAX_AREA_KM2) {
        toast(t("Zoom in. Searches are limited to about 200 by 200 km."));
        return;
      }
      setAoiHeld(true);
      applyArea(geometry, "Map view", null);
    } catch (caught) {
      toast.error(caught instanceof Error ? t(caught.message) : t("This view cannot be searched."));
    }
  }

  function rerun(patch: Partial<Filters>) {
    updateFilters(patch);
    if (geometry) void runSearch(geometry, selectedId);
  }

  function commitDates(next: { from: string; to: string }) {
    const assessed = assessDateRange(next.from, next.to);
    if (!assessed.complete) return;
    updateFilters({ dates: next });
    if (assessed.error) {
      setStatus("error");
      setError(assessed.error);
      return;
    }
    if (geometryRef.current) void runSearch(geometryRef.current, selectedIdRef.current);
  }

  function adjustCloud(value: number, immediate: boolean) {
    updateFilters({ cloud: value });
    if (immediate && geometryRef.current) syncAddress(geometryRef.current, selectedIdRef.current);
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

  function setAllSources(enabled: boolean) {
    rerun({ sources: enabled ? [...SEARCHABLE_IDS] : [] });
  }

  function remember(next: Favorite[]) {
    setFavorites(next);
    const message = storeFavorites(next);
    if (message) toast.error(t(message));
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
        title: sceneFavoriteTitle(result),
        areaName: placeLabel,
        subtitle: result.catalogLink ? "Provider link" : `${result.acquiredLabel} · ${result.resolutionLabel}`,
        center: viewNow?.center ?? (geometry ? centroid(geometry) : view.center),
        zoom: viewNow?.zoom ?? view.zoom,
        geometry,
        result,
      },
      ...favorites,
    ]);
    toast(t("Scene saved in this browser."));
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
        title: areaFavoriteTitle(placeLabel, geometry),
        subtitle: formatAreaKm2(areaKm2(geometry)),
        center: viewNow?.center ?? centroid(geometry),
        zoom: viewNow?.zoom ?? 11,
        geometry,
        result: null,
      },
      ...favorites,
    ]);
    toast(t("Area saved in this browser."));
  }

  function restoreFavorite(favorite: Favorite) {
    setPanelMode("results");
    setPanelOpen(true);
    if (favorite.kind === "imagery" && favorite.result) {
      const result = favorite.result;
      if (favorite.geometry) {
        setAoiHeld(true);
        setPlaceLabel(favorite.areaName ?? null);
        rememberSearchKind("polygon", null);
        mapRef.current?.fit(geometryBBox(favorite.geometry));
        void runSearch(favorite.geometry, result.id);
        return;
      }
      mapRef.current?.fly(favorite.center[0], favorite.center[1], favorite.zoom);
      setResults((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setSelectedId(result.id);
      setPreviewHidden(false);
      setPreviewFailed(false);
      return;
    }
    if (favorite.geometry) {
      setAoiHeld(favorite.kind !== "place");
      const title = favorite.title === "Saved area" || favorite.title.toLowerCase() === "area" ? null : favorite.title;
      setPlaceLabel(title);
      rememberSearchKind(favorite.kind === "place" ? "area" : "polygon", null);
      mapRef.current?.fit(geometryBBox(favorite.geometry));
      void runSearch(favorite.geometry, null);
      return;
    }
    mapRef.current?.fly(favorite.center[0], favorite.center[1], favorite.zoom);
  }

  function addMeasurePoint(lng: number, lat: number) {
    const live = measureLive.current;
    if (live.mode === "point") {
      if (live.finished) {
        setMeasurePoints([[lng, lat]]);
        setMeasureFinished(false);
        return;
      }
      setMeasurePoints((current) => [...current, [lng, lat]]);
      return;
    }
    if (live.finished) {
      setMeasurePoints([[lng, lat]]);
      setMeasureFinished(false);
      return;
    }
    setMeasurePoints((current) => [...current, [lng, lat]]);
  }

  function moveMeasure(lng: number, lat: number) {
    const live = measureLive.current;
    if (!live.open || live.finished || live.mode === "point") return;
    setMeasureCursor([lng, lat]);
  }

  function finishMeasure() {
    const live = measureLive.current;
    if (live.mode === "distance" && live.points.length < 2) return;
    if (live.mode === "area" && live.points.length < 3) return;
    if (live.mode === "point" && live.points.length < 1) return;
    setMeasureFinished(true);
    setMeasureCursor(null);
  }

  function endMeasure() {
    const settled = measureAfterContextMenu(measureLive.current.points);
    setMeasurePoints(settled.points);
    setMeasureFinished(settled.finished);
    setMeasureCursor(null);
    setMeasureOpen(settled.open);
  }

  function clearMeasure() {
    setMeasurePoints([]);
    setMeasureCursor(null);
    setMeasureFinished(false);
    setMeasureOpen(false);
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
      sort,
    });
    const note = selected?.shareAccessNote ?? "This link opens the current map view in Nadir and searches the public catalogs again. It does not sign anyone into a provider.";
    setSharePath(written.path);
    setShareNote(note);
    setShareSimplified(written.geometrySimplified);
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
      toast.error(t("Copy failed. Select the link and copy it manually."));
    }
  }

  const portalView: PortalView = {
    center: geometry ? centroid(geometry) : view.center,
    zoom: view.zoom,
    geometry,
    from: dates.from,
    to: dates.to,
  };
  const aoiKey = geometry ? aoiCacheKey(geometry) : null;
  const clearById: Record<string, number | null> = {};
  const cloudById: Record<string, number | null> = {};
  if (aoiKey) {
    for (const [id, value] of Object.entries(stats)) {
      const split = id.lastIndexOf("|");
      if (split <= 0 || id.slice(split + 1) !== aoiKey) continue;
      const sceneId = id.slice(0, split);
      clearById[sceneId] = value.clear;
      cloudById[sceneId] = value.cloud;
    }
  }
  if (geometry) {
    for (const result of results) {
      if (result.sourceId !== "sentinel-2" || typeof result.areaCloudCover !== "number") continue;
      if (cloudById[result.id] == null) cloudById[result.id] = result.areaCloudCover;
    }
  }
  const selectedCandidate = findSelected(results, portalView, selectedId);
  const selectedClear = selectedCandidate ? (geometry ? clearById[selectedCandidate.id] : null) : null;
  const selectedCloud = selectedCandidate ? (geometry ? cloudById[selectedCandidate.id] : null) : null;
  const selected = selectedCandidate && withinCloudLimit(selectedCandidate, cloud, selectedClear, selectedCloud) ? selectedCandidate : null;
  const accountLink = selected ? sceneAccountLink(selected) : null;
  const stretchBox = geometry ? geometryBBox(geometry) : view.bounds;
  const ndviPreview =
    NDVI_ENABLED && ndvi && selected && supportsNdvi(selected.sourceId) && selected.bbox
      ? {
          type: "tiles" as const,
          pathTemplate: `/api/imagery/ndvi?source=${encodeURIComponent(selected.sourceId)}&item=${encodeURIComponent(selected.itemId)}&z={z}&x={x}&y={y}`,
          tileSize: 256 as const,
          maxZoom: 18,
          fallbackPath: null,
          bbox: selected.bbox,
        }
      : null;
  const preview = ndviPreview ?? (!previewHidden && selected && !previewFailed ? scenePreview(selected, stretchBox) : null);
  const measureKept = measureFinished && measurePoints.length > 0;
  const drawnExport = geometry && placeLabel === "Drawn area" ? areaExport(geometry) : null;
  const weatherAt = geometry ? { lat: centroid(geometry)[1], lon: centroid(geometry)[0] } : located;
  const measureExport = measureFinished ? measurementFeature(measureMode, measurePoints) : null;
  const measureData = measureOpen || measureKept ? measureFeatures(measureMode, measurePoints, measureCursor, measureFinished) : null;
  const measureText = measureOpen || measureKept ? measureLabel(measureMode, measurePoints, measureCursor, measureFinished, distanceUnit, areaUnit) : null;
  const measureAt = measureOpen || measureKept ? measureAnchor(measureMode, measurePoints, measureCursor, measureFinished) : null;
  const footprints: MapFootprint[] = results
    .filter((result) => sceneInDateRange(result, dates.from, dates.to) && result.footprint && withinCloudLimit(result, cloud, geometry ? clearById[result.id] : null, geometry ? cloudById[result.id] : null))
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
          pillOpen={!panelOpen && results.length > 0}
          cardOpen={Boolean(selected && !panelOpen)}
          onDraw={(next) => {
            try {
              setAoiHeld(true);
              applyArea(next, "Drawn area", null, "polygon");
            } catch (caught) {
              toast.error(caught instanceof Error ? t(caught.message) : t("That rectangle cannot be searched."));
              setDrawMode(false);
            }
          }}
          onView={setView}
          onReady={() => {
            mapReady.current = true;
            consumeShare();
          }}
          showAoi={aoiShown}
          onHideAoi={() => setAoiShown(nextAoiShown("hide"))}
          measureActive={measureOpen}
          measureData={measureData}
          measureLabel={measureText}
          measureAnchor={measureAt}
          onMeasurePoint={addMeasurePoint}
          onMeasureCursor={moveMeasure}
          onMeasureFinish={finishMeasure}
          onMeasureEnd={endMeasure}
          onClearMeasure={clearMeasure}
          onPreviewError={() => setPreviewFailed(true)}
        />
        <div className="map-chrome short-screen">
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
            onToggleDraw={() => {
              setDrawMode((value) => !value);
              setMeasureOpen(false);
            }}
            measureOpen={measureOpen}
            measureMode={measureMode}
            distanceUnit={distanceUnit}
            areaUnit={areaUnit}
            measureReadout={measureText}
            onToggleMeasure={() => {
              setMeasureOpen((open) => !open);
              setDrawMode(false);
            }}
            onMeasureMode={(mode) => {
              setMeasureMode(mode);
              setMeasurePoints([]);
              setMeasureCursor(null);
              setMeasureFinished(false);
            }}
            onDistanceUnit={setDistanceUnit}
            onAreaUnit={setAreaUnit}
            onMeasureClear={clearMeasure}
            onFile={(file) => void chooseFile(file)}
            onCoordinates={chooseCoordinate}
            onFavorites={() => {
              setPanelMode("favorites");
              setPanelOpen(true);
            }}
            onShare={openShare}
          />
          {measureExport ? <FormatLinks feature={measureExport} /> : null}
          <button
            type="button"
            className="glass pointer-events-auto inline-flex h-11 max-w-full items-center rounded-full px-4 text-sm font-medium leading-none"
            disabled={!drawMode && status === "loading"}
            onClick={drawMode ? () => setDrawMode(false) : searchView}
          >
            {drawMode ? t("Drag a rectangle, or click points and click the start to close. Esc cancels.") : status === "loading" ? t("Searching catalogs…") : viewTooBig ? t("Zoom in to search this view") : t("Search this area")}
          </button>
          {geometry ? (
            <div className="glass pointer-events-auto flex max-w-full items-center gap-3 rounded-full px-3 text-sm leading-none">
              <button
                type="button"
                className="inline-flex h-11 min-w-0 items-center truncate bg-transparent p-0 text-left text-sm leading-none"
                onClick={() => setAoiShown(nextAoiShown("show"))}
              >
                {searchKind === "point" ? (placeLabel ?? t("Location")) : `${placeLabel ? t(placeLabel) : t("Search area")} · ${formatAreaKm2(areaKm2(geometry), locale)}`}
              </button>
              <button type="button" className="inline-flex h-11 shrink-0 items-center bg-transparent p-0 text-sm font-medium leading-none text-blue" onClick={saveArea}>{areaSaved ? t("Saved") : t("Save")}</button>
              <button
                type="button"
                className="inline-flex h-11 shrink-0 items-center bg-transparent p-0 text-sm leading-none text-muted"
                onClick={clearSearch}
                aria-label={t("Clear area")}
              >
                {t("Clear")}
              </button>
            </div>
          ) : null}
          {WEATHER_DOWNLOADS && weatherAt && showWeatherButton(weatherAt.lat, weatherAt.lon, weatherReady) ? (
            <button
              type="button"
              className="glass pointer-events-auto inline-flex h-11 items-center rounded-full px-4 text-sm font-medium leading-none disabled:opacity-60"
              disabled={weatherBusy}
              aria-busy={weatherBusy}
              onClick={() => void downloadWeather(weatherAt)}
            >
              {weatherBusy ? t("Preparing file…") : t("Download weather")}
            </button>
          ) : null}
          {drawnExport ? <FormatLinks feature={drawnExport} /> : null}
          {notice ? <p className="glass pointer-events-auto rounded-2xl px-3 py-2 text-xs leading-5">{t(notice)}</p> : null}
          {status === "idle" && !panelOpen ? (
            <section className="idle-card glass pointer-events-auto w-full rounded-3xl p-4">
              <h1 className="text-[17px] font-semibold tracking-tight">{t("Find imagery for a place")}</h1>
              <p className="mt-1 text-sm text-muted">{t("Search a place, coordinates, a box, or a boundary.")}</p>
              <div className="mt-3 flex gap-2">
                {tryCity ? (
                  <button
                    type="button"
                    className="inline-flex h-11 items-center rounded-full bg-blue px-4 text-sm font-medium text-white"
                    onClick={() => {
                      setAoiHeld(false);
                      applyArea(boxAround(tryCity.lng, tryCity.lat, 8), tryCity.name, null);
                    }}
                  >
                    {fill("Try {name}", { name: tryCity.name })}
                  </button>
                ) : null}
                <button type="button" className="inline-flex h-11 items-center rounded-full bg-black/5 px-4 text-sm font-medium" onClick={() => setSourcesOpen(true)}>
                  {t("About")}
                </button>
              </div>
            </section>
          ) : null}
        </div>
        {selected ? (
          <div className={`scene-card ${panelOpen ? "scene-card-panel hidden md:flex" : "flex"}`}>
            <div className="glass pointer-events-auto w-full max-w-[22rem] rounded-xl px-2.5 py-1.5">
              <p className="truncate text-xs leading-4">
                <span className="font-semibold">{overlayResolution(selected.resolutionLabel)}</span>
                <span className="text-muted">
                  {" "}
                  {CATALOG_BY_ID[selected.sourceId]?.label ?? selected.sourceName}
                  {selected.acquiredAt || selected.acquiredLabel ? ` · ${shortDate(shownAcquired(selected.acquiredAt, selected.acquiredLabel, locale))}` : ""}
                </span>
              </p>
              {preview ? (
                <div className="mt-1 flex items-center gap-2">
                  <span className="shrink-0 text-[11px] tabular-nums leading-none text-muted">{fill("Opacity {n}%", { n: Math.round(opacity * 100) })}</span>
                  <Slider compact thumbLabel={t("Opacity")} value={[Math.round(opacity * 100)]} min={20} max={100} step={5} onValueChange={(value) => setOpacity((value[0] ?? 60) / 100)} />
                </div>
              ) : null}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] font-medium leading-none">
                <button type="button" className="inline-flex h-7 items-center bg-transparent p-0 text-[11px] font-medium leading-none text-blue" onClick={() => setPreviewHidden((value) => !value)}>
                  {previewHidden ? t("Show") : t("Hide")}
                </button>
                {NDVI_ENABLED && selected && supportsNdvi(selected.sourceId) ? (
                  <button type="button" aria-pressed={ndvi} className="inline-flex h-7 items-center bg-transparent p-0 text-[11px] font-medium leading-none text-blue" onClick={() => setNdvi((value) => !value)}>
                    {t("NDVI")}
                  </button>
                ) : null}
                {NDVI_ENABLED && ndvi && selected && supportsNdvi(selected.sourceId) ? (
                  <span className="inline-flex items-center gap-1 text-[11px] leading-none text-muted">
                    -1
                    <span className="h-2 w-14 rounded-full" style={{ background: "linear-gradient(90deg, #a52626, #f0c828, #208c38)" }} />
                    1
                  </span>
                ) : null}
                {accountLink ? (
                  <a className="inline-flex h-7 items-center text-[11px] font-medium leading-none text-blue" href={accountLink.href} target="_blank" rel="noreferrer">
                    {accountLink.label}
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {panelOpen ? (
          <div className="sheet-frame">
            <ResultsPanel
              mode={panelMode}
              status={status}
              error={error}
              results={results}
              sources={sources}
              selectedId={selectedId}
              detailOpen={detailOpen}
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
              onClose={() => setPanelOpen(false)}
              onSelect={(id) => {
                if (!id) {
                  setDetailOpen(false);
                  return;
                }
                chooseScene(id, false);
              }}
              onInspect={(id) => chooseScene(id, true)}
              onAccess={setAccess}
              onSort={changeSort}
              loadingMore={loadingMore}
              onShowMore={(id) => void showMore(id)}
              onSourceFocus={setSourceFocus}
              onDates={commitDates}
              onCloud={adjustCloud}
              onToggleSource={toggleSource}
              onSetAllSources={setAllSources}
              onToggleFootprints={() => setShowFootprints((value) => !value)}
              onSaveResult={saveResult}
              onSaveArea={saveArea}
              onRemoveFavorite={(id) => remember(favorites.filter((favorite) => favorite.id !== id))}
              onRestoreFavorite={restoreFavorite}
              onOpenSources={() => setSourcesOpen(true)}
              areaSaved={areaSaved}
              clearById={clearById}
              cloudById={cloudById}
              upscalingId={upscalingId}
              upscaleNote={upscaleNote}
              onUpscale={startUpscale}
            />
          </div>
        ) : results.length > 0 ? (
          <button type="button" className="scene-pill glass text-sm font-medium" onClick={() => { setPanelMode("results"); setPanelOpen(true); }}>
            {results.length === 1 ? t("1 scene") : fill("{n} scenes", { n: results.length })}
          </button>
        ) : null}
        <SourcesDialog open={sourcesOpen} onOpenChange={setSourcesOpen} />
        <Dialog open={shareOpen} onOpenChange={setShareOpen}>
          <DialogContent>
            <DialogTitle>{t("Share this view")}</DialogTitle>
            <DialogDescription>
              {t(shareNote)}
              {shareSimplified ? ` ${t("The polygon was too long, so the link uses its bounding box.")}` : ""}
            </DialogDescription>
            <input readOnly value={typeof window === "undefined" ? sharePath : `${window.location.origin}${sharePath}`} className="mt-4 h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm" />
            <button type="button" className="mt-3 h-10 w-full rounded-full bg-blue text-sm font-medium text-white" onClick={() => void copyShare()}>
              {copied ? t("Copied") : t("Copy link")}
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

function resultsInRange(results: ImageryResult[], dates: { from: string; to: string }): ImageryResult[] {
  return results.filter((result) => sceneInDateRange(result, dates.from, dates.to));
}

function mergeResults(current: ImageryResult[], incoming: ImageryResult[]): ImageryResult[] {
  const merged = new Map(current.map((result) => [result.id, result]));
  for (const result of incoming) merged.set(result.id, result);
  return [...merged.values()];
}

function scenePreview(result: ImageryResult, bbox: [number, number, number, number]) {
  const preview = previewFromResult(result.preview, result.bbox);
  if (preview?.type === "tiles" && result.sourceId === "sentinel-1") {
    return { ...preview, pathTemplate: withStretchBBox(preview.pathTemplate, bbox) };
  }
  return preview;
}

function overlayResolution(label: string): string {
  return label.replace(/\s+range\s+·.*$/, "");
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

function areaExport(geometry: AreaGeometry): ExportFeature {
  const polygon = geometry.type === "Polygon" ? geometry : { type: "Polygon" as const, coordinates: geometry.coordinates[0] ?? [] };
  const ring = (polygon.coordinates[0] ?? []) as LngLat[];
  return { name: "area", geometry: polygon, properties: areaAttributes(areaKm2(geometry) * 1_000_000, ring) };
}

function FormatLinks({ feature }: { feature: ExportFeature }) {
  const links = [
    ["geojson", "GeoJSON"],
    ["kml", "KML"],
    ["shp", "Shapefile"],
  ] as const;
  return (
    <div className="glass pointer-events-auto flex max-w-full items-center gap-3 rounded-full px-3 text-sm leading-none">
      {links.map(([format, label]) => (
        <button
          key={format}
          type="button"
          className="inline-flex h-11 items-center bg-transparent p-0 text-sm font-medium leading-none text-blue"
          onClick={() => {
            void geometryFile(feature, format).then((file) => {
              const url = URL.createObjectURL(file.blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = file.filename;
              link.click();
              URL.revokeObjectURL(url);
            });
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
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
