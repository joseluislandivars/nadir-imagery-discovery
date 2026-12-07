"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ExternalLink, Info, Star, X } from "lucide-react";
import { CATALOGS, CATALOG_BY_ID, SEARCHABLE_IDS, SOURCE_HINTS, catalogColor, sourceSelection } from "@/lib/catalog";
import { DATE_PRESETS, activeDatePreset, presetRange } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { formatAreaKm2 } from "@/lib/format";
import { areaKm2, geometryBBox } from "@/lib/geo";
import { downloadScenes } from "@/lib/bulk-download";
import { CLIP_SOURCES, analysisDownloadHref, areaDownloadHref, ndviDownloadHref } from "@/lib/downloads";
import { NDVI_ENABLED, supportsNdvi } from "@/lib/ndvi";
import { PreparedDownload } from "@/components/prepared-download";
import { fullFileHref } from "@/lib/tiles";
import { HlsBands } from "@/components/hls-bands";
import { ReflectanceLinks } from "@/components/reflectance-links";
import { buildCommercialCards } from "@/lib/commercial";
import { sceneAccountLink } from "@/lib/portals";
import { CLOUD_FREE_SOURCES } from "@/lib/analysis";
import { UPSCALE_SOURCE_IDS, upscaleModelFor } from "@/lib/upscale";
import { visibleScenes, withinCloudLimit } from "@/lib/view-results";
import type { AccessFilter, AreaGeometry, Favorite, ImageryResult, ResultSort, SourceStatus } from "@/lib/types";
import { useFill, useLocale, useT } from "@/components/locale";
import { shownAcquired, shownCloudLabel, shownCloudPair, shownSceneLine, translate, type Locale } from "@/lib/i18n";
import { Slider } from "@/components/ui/slider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function ResultsPanel({
  mode,
  status,
  error,
  results,
  sources,
  selectedId,
  detailOpen,
  access,
  sort,
  sourceFocus,
  dates,
  cloud,
  enabledSources,
  showFootprints,
  favorites,
  areaLabel,
  center,
  zoom,
  geometry,
  onClose,
  onSelect,
  onInspect,
  onAccess,
  onSort,
  loadingMore,
  onShowMore,
  onSourceFocus,
  onDates,
  onCloud,
  onToggleSource,
  onSetAllSources,
  onToggleFootprints,
  onSaveResult,
  onSaveArea,
  onRemoveFavorite,
  onRestoreFavorite,
  onOpenSources,
  areaSaved,
  clearById,
  cloudById,
  upscalingId,
  upscaleNote,
  onUpscale,
}: {
  mode: "results" | "favorites";
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  results: ImageryResult[];
  sources: SourceStatus[];
  selectedId: string | null;
  detailOpen: boolean;
  access: AccessFilter;
  sort: ResultSort;
  sourceFocus: string | null;
  dates: { from: string; to: string };
  cloud: number;
  enabledSources: string[];
  showFootprints: boolean;
  favorites: Favorite[];
  areaLabel: string | null;
  center: [number, number] | null;
  zoom: number | null;
  geometry: AreaGeometry | null;
  onClose: () => void;
  onSelect: (id: string | null) => void;
  onInspect: (id: string) => void;
  onAccess: (value: AccessFilter) => void;
  onSort: (value: ResultSort) => void;
  loadingMore: string | null;
  onShowMore: (sourceId: string) => void;
  onSourceFocus: (id: string | null) => void;
  onDates: (dates: { from: string; to: string }) => void;
  onCloud: (value: number, committed: boolean) => void;
  onToggleSource: (id: string) => void;
  onSetAllSources: (enabled: boolean) => void;
  onToggleFootprints: () => void;
  onSaveResult: (result: ImageryResult) => void;
  onSaveArea: () => void;
  onRemoveFavorite: (id: string) => void;
  onRestoreFavorite: (favorite: Favorite) => void;
  onOpenSources: () => void;
  areaSaved: boolean;
  clearById: Record<string, number | null | undefined>;
  cloudById: Record<string, number | null | undefined>;
  upscalingId: string | null;
  upscaleNote: { id: string; text: string } | null;
  onUpscale: (result: ImageryResult) => void;
}) {
  const t = useT();
  const fill = useFill();
  const locale = useLocale();
  const handoffs = buildCommercialCards({ center, zoom, geometry, from: dates.from, to: dates.to });
  const selectedCandidate =
    results.find((result) => result.id === selectedId) ??
    handoffs.find((result) => result.id === selectedId) ??
    null;
  const reading = (id: string): number | null | undefined => (geometry ? (id in clearById ? clearById[id] : undefined) : null);
  const cloudReading = (id: string): number | null | undefined => (geometry ? (id in cloudById ? cloudById[id] : undefined) : null);
  const readings: Record<string, number | null | undefined> = {};
  const clouds: Record<string, number | null | undefined> = {};
  for (const result of results) {
    readings[result.id] = reading(result.id);
    clouds[result.id] = cloudReading(result.id);
  }
  const shown = selectedCandidate && withinCloudLimit(selectedCandidate, cloud, selectedCandidate ? readings[selectedCandidate.id] : null, selectedCandidate ? clouds[selectedCandidate.id] : null) ? selectedCandidate : null;
  const selected = detailOpen ? shown : null;
  const scenes = visibleScenes(results, access, sourceFocus, sort, cloud, readings, clouds, dates);
  const cloudOff = CLOUD_FREE_SOURCES.has(sourceFocus ?? "");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [draftDates, setDraftDates] = useState(dates);
  const dateTimer = useRef<number | null>(null);
  useEffect(() => {
    setDraftDates(dates);
  }, [dates.from, dates.to]);
  useEffect(() => {
    return () => {
      if (dateTimer.current != null) window.clearTimeout(dateTimer.current);
    };
  }, []);
  function editDates(next: { from: string; to: string }) {
    setDraftDates(next);
    if (dateTimer.current != null) window.clearTimeout(dateTimer.current);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.from) || !/^\d{4}-\d{2}-\d{2}$/.test(next.to)) return;
    dateTimer.current = window.setTimeout(() => onDates(next), 450);
  }
  const showHandoffs = sourceFocus == null || !CATALOG_BY_ID[sourceFocus]?.searchable;
  const accountCards = showHandoffs && access !== "paid" ? handoffs.filter((result) => result.priceKind === "free") : [];
  const quoteCards = showHandoffs && access !== "free" ? handoffs.filter((result) => result.priceKind === "quote") : [];

  return (
    <aside className="results-sheet glass pointer-events-auto flex min-w-0 flex-col overflow-x-hidden overflow-y-hidden rounded-3xl">
      <header className="flex items-center gap-1 px-2 pt-2 pb-1">
        {mode === "results" && selected ? (
          <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-black/5" onClick={() => onSelect(null)} aria-label={t("Back to results")}>
            <ChevronLeft className="h-4 w-4" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold tracking-tight">
            {mode === "favorites" ? t("Favorites") : selected ? selected.sourceName : t("Imagery")}
          </h2>
          <p className="truncate text-xs text-muted">
            {mode === "favorites"
              ? t("Saved in this browser only.")
              : selected
                ? selected.providerName
                : areaLabel ? t(areaLabel) : t("Public catalogs for this area")}
          </p>
        </div>
        <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-black/5" onClick={onClose} aria-label={t("Close panel")}>
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {mode === "favorites" ? (
          <FavoritesList favorites={favorites} onRestore={onRestoreFavorite} onRemove={onRemoveFavorite} />
        ) : selected ? (
          <Detail
            result={selected}
            saved={favorites.some((favorite) => favorite.result?.id === selected.id)}
            clear={clearById[selected.id]}
            aoiCloud={cloudById[selected.id]}
            areaHref={areaHrefFor(selected, geometry)}
            geometry={geometry}
            upscaling={upscalingId === selected.id}
            upscaleNote={upscaleNote?.id === selected.id ? upscaleNote.text : null}
            onUpscale={() => onUpscale(selected)}
            onSave={() => onSaveResult(selected)}
          />
        ) : (
          <>
            <div className="grid grid-cols-3 rounded-full bg-black/5 p-0.5 text-sm" role="radiogroup" aria-label={t("Cost")}>
              {(["all", "free", "paid"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={access === value}
                  className={cn("h-8 rounded-full text-sm", access === value && "bg-white shadow-sm")}
                  onClick={() => onAccess(value)}
                >
                  {t(value === "all" ? "All" : value === "free" ? "Free" : "Paid")}
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {DATE_PRESETS.map((preset) => (
                <Preset key={preset.label} label={t(preset.label)} pressed={activeDatePreset(dates) === preset.label} onClick={() => onDates(presetRange(preset))} />
              ))}
            </div>
            <div className="mt-1.5 grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
              <label className="min-w-0 text-xs text-muted">
                {t("From")}
                <input type="date" value={draftDates.from} max={draftDates.to} onChange={(event) => { if (event.target.value) editDates({ ...draftDates, from: event.target.value }); }} className="mt-0.5 h-8 w-full min-w-0 max-w-full rounded-lg border border-black/10 bg-white px-1.5 text-xs text-ink" />
              </label>
              <label className="min-w-0 text-xs text-muted">
                {t("To")}
                <input type="date" value={draftDates.to} min={draftDates.from} onChange={(event) => { if (event.target.value) editDates({ ...draftDates, to: event.target.value }); }} className="mt-0.5 h-8 w-full min-w-0 max-w-full rounded-lg border border-black/10 bg-white px-1.5 text-xs text-ink" />
              </label>
            </div>
            <label className={cn("mt-2 block text-xs tabular-nums text-muted", cloudOff && "pointer-events-none opacity-40")}>
              {fill("Cloud cover up to {n}%", { n: cloud })}
              <Slider
                thumbLabel={t("Maximum cloud cover")}
                value={[cloud]}
                min={0}
                max={100}
                step={5}
                disabled={cloudOff}
                onValueChange={(value) => onCloud(value[0] ?? cloud, false)}
                onValueCommit={(value) => onCloud(value[0] ?? cloud, true)}
                className="mt-1"
              />
            </label>
            <div className="mt-2 flex min-w-0 flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 text-xs text-muted">
                {t("Sort")}
                <select value={sort} onChange={(event) => onSort(event.target.value as ResultSort)} className="mt-0.5 h-8 w-full min-w-0 rounded-full border border-black/10 bg-white px-2 text-xs text-ink">
                  <option value="newest">{t("Newest")}</option>
                  <option value="oldest">{t("Oldest")}</option>
                  <option value="sharpest">{t("Finest resolution")}</option>
                  <option value="clearest">{t("Least cloudy")}</option>
                </select>
              </label>
              <button type="button" className="inline-flex h-8 shrink-0 items-center text-xs font-medium text-blue" onClick={onSaveArea} disabled={!center}>
                {areaSaved ? t("Area saved") : t("Save area")}
              </button>
            </div>
            <div className="mt-2">
              <div className="mb-0.5 flex items-center justify-between">
                <p className="text-xs font-medium text-muted">{t("Sources")}</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showFootprints}
                  className={cn("text-xs font-medium", showFootprints ? "text-blue" : "text-muted")}
                  onClick={onToggleFootprints}
                >
                  {t("Show footprints")}
                </button>
              </div>
              <div className="grid">
                <SelectAll enabledSources={enabledSources} onSetAllSources={onSetAllSources} />
                {CATALOGS.filter((catalog) => catalog.searchable).map((catalog) => {
                  const statusRow = sources.find((source) => source.id === catalog.id);
                  const count = scenes.filter((result) => result.sourceId === catalog.id).length;
                  const enabled = enabledSources.includes(catalog.id);
                  return (
                    <div
                      key={catalog.id}
                      className={cn("flex h-8 min-w-0 items-center rounded-lg pr-0.5 pl-1.5", sourceFocus === catalog.id && "bg-black/5")}
                    >
                      <div className="flex h-8 min-w-0 flex-1 items-center">
                        <button
                          type="button"
                          onClick={() => onSourceFocus(sourceFocus === catalog.id ? null : catalog.id)}
                          className="flex h-8 min-w-0 shrink items-center gap-1.5 overflow-hidden text-left"
                        >
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: catalog.color, opacity: enabled ? 1 : 0.3 }} />
                          <span className="truncate text-[13px] font-medium leading-none">{catalog.label}</span>
                        </button>
                        {SOURCE_HINTS[catalog.id] ? <SourceHint text={t(SOURCE_HINTS[catalog.id] ?? "")} /> : null}
                      </div>
                      <span className="w-11 shrink-0 text-right text-xs leading-none tabular-nums text-muted">{statusRow?.status === "error" ? t("Error") : count}</span>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={enabled}
                        aria-label={fill("Search {name}", { name: catalog.label })}
                        className="grid h-8 w-8 shrink-0 place-items-center"
                        onClick={() => onToggleSource(catalog.id)}
                      >
                        <span className={cn("grid h-4 w-4 place-items-center rounded border text-[10px] leading-none", enabled ? "border-blue bg-blue text-white" : "border-black/20")}>{enabled ? "✓" : ""}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
              {sources.filter((source) => source.status === "error").map((source) => (
                <p key={source.id} className="mt-2 rounded-xl bg-[#fff4f2] px-2 py-1.5 text-xs text-[#9f2d20]">
                  {CATALOG_BY_ID[source.id]?.label ?? source.id}: {t(source.message ?? "")}
                </p>
              ))}
              {sources.filter((source) => source.message && source.status === "ok").map((source) => (
                <div key={source.id} className="mt-1">
                  <p className="text-[11px] text-muted">{CATALOG_BY_ID[source.id]?.label}: {t(source.message ?? "")}</p>
                  {source.more ? (
                    <button
                      type="button"
                      className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-blue disabled:opacity-60"
                      disabled={loadingMore === source.id}
                      aria-busy={loadingMore === source.id}
                      onClick={() => onShowMore(source.id)}
                    >
                      {loadingMore === source.id ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black/15 border-t-black/70" aria-hidden="true" /> : null}
                      {t("Show 12 more")}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="mt-2 min-w-0">
              {status === "loading" ? <Skeleton /> : null}
              {status === "error" && error ? <p className="rounded-xl bg-[#fff4f2] px-3 py-2 text-sm text-[#9f2d20]">{t(error)}</p> : null}
              {status !== "loading" && !error && access !== "paid" && scenes.length === 0 ? (
                <p className="rounded-xl bg-black/[0.04] px-3 py-3 text-sm text-muted">
                  {t("No scenes. Widen the dates or the area.")}
                </p>
              ) : null}
              {scenes.some((result) => checked.has(result.id)) ? (
                <button
                  type="button"
                  disabled={downloading}
                  aria-busy={downloading}
                  className="mb-1.5 inline-flex h-8 w-full items-center justify-center gap-2 rounded-full bg-blue px-3 text-sm font-medium text-white disabled:opacity-60"
                  onClick={() => {
                    const hrefs = scenes.flatMap((result) => {
                      if (!checked.has(result.id)) return [];
                      const href = analysisDownloadHref(result.sourceId, result.assets, geometry);
                      const index = NDVI_ENABLED && supportsNdvi(result.sourceId) ? ndviDownloadHref(result.sourceId, result.itemId, geometry) : null;
                      return [href, index].filter((item): item is string => Boolean(item));
                    });
                    setDownloadNote(null);
                    setDownloading(true);
                    void downloadScenes(hrefs)
                      .catch((error: unknown) => {
                        setDownloadNote(error instanceof Error ? error.message : "That download is not available.");
                      })
                      .finally(() => setDownloading(false));
                  }}
                >
                  {downloading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" /> : null}
                  {fill("Download selected ({n})", { n: scenes.filter((result) => checked.has(result.id)).length })}
                </button>
              ) : null}
              {downloadNote ? <p className="mb-1.5 text-center text-xs text-[#9f2d20]">{t(downloadNote)}</p> : null}
              <ul className="grid min-w-0 gap-0.5">
                {scenes.map((result) => (
                  <li key={result.id}>
                    <SceneRow
                      result={result}
                      current={result.id === selectedId}
                      checked={checked.has(result.id)}
                      cloud={readings[result.id]}
                      aoiCloud={clouds[result.id]}
                      onSelect={() => onSelect(result.id)}
                      onInspect={() => onInspect(result.id)}
                      onToggle={() =>
                        setChecked((current) => {
                          const next = new Set(current);
                          if (next.has(result.id)) next.delete(result.id);
                          else next.add(result.id);
                          return next;
                        })
                      }
                    />
                  </li>
                ))}
              </ul>
              {accountCards.length > 0 ? (
                <HandoffGroup title={t("Portals")} cards={accountCards} shownId={selectedId} onSelect={onSelect} onInspect={onInspect} />
              ) : null}
              {quoteCards.length > 0 ? (
                <HandoffGroup title={t("Quotes")} cards={quoteCards} shownId={selectedId} onSelect={onSelect} onInspect={onInspect} />
              ) : null}
              <button type="button" className="mt-2 text-xs font-medium text-blue" onClick={onOpenSources}>
                {t("About")}
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

function shownFavorite(favorite: Favorite, language: Locale): string {
  if (favorite.kind === "imagery" && favorite.result) {
    const result = favorite.result;
    return `${result.sourceName} · ${shownAcquired(result.acquiredAt, result.acquiredLabel, language)}`;
  }
  return translate(language, favorite.title);
}

function SourceHint({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);

  function closeIfUnpinned() {
    if (!pinned.current) setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) pinned.current = false;
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={text}
          className="grid h-8 w-7 shrink-0 place-items-center rounded-full text-muted"
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={closeIfUnpinned}
          onFocus={() => setOpen(true)}
          onBlur={closeIfUnpinned}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (pinned.current) {
              pinned.current = false;
              setOpen(false);
              return;
            }
            pinned.current = true;
            setOpen(true);
          }}
        >
          <Info className="h-3.5 w-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={2}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="z-50 w-max max-w-[16rem] rounded-lg px-2 py-1 text-xs leading-snug text-ink"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}

function SceneRow({
  result,
  onSelect,
  onInspect,
  onToggle,
  current = false,
  checked = false,
  cloud,
  aoiCloud,
  selectable = true,
}: {
  result: ImageryResult;
  onSelect: () => void;
  onInspect: () => void;
  onToggle?: () => void;
  current?: boolean;
  checked?: boolean;
  cloud?: number | null;
  aoiCloud?: number | null;
  selectable?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const className = cn("flex w-full min-w-0 max-w-full items-center gap-0.5 overflow-hidden rounded-xl px-0.5 py-1 text-left hover:bg-black/5", current && "bg-black/[0.06] ring-1 ring-inset ring-black/15");
  const quoteHref = result.priceKind === "quote" ? result.externalUrl : null;
  const pair = shownCloudPair(result, aoiCloud);
  const pairLabel = pair ? `${t("Cloud over your area")} ${t(pair.area)} · ${t("Cloud (whole tile)")} ${t(pair.tile)}` : null;
  const body = <SceneRowBody result={result} cloud={cloud} aoiCloud={aoiCloud} pairLabel={pairLabel} />;
  return (
    <div className={className}>
      {selectable ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={pairLabel ? `${shownSceneLine(result, locale, cloud, aoiCloud)}. ${pairLabel}` : shownSceneLine(result, locale, cloud, aoiCloud)}
          className="grid h-8 w-8 shrink-0 place-items-center"
          onClick={onToggle}
        >
          <span className={cn("grid h-4 w-4 place-items-center rounded border text-[10px] leading-none", checked ? "border-blue bg-blue text-white" : "border-black/20")}>{checked ? "✓" : ""}</span>
        </button>
      ) : null}
      {quoteHref ? (
        <a href={quoteHref} target="_blank" rel="noreferrer" aria-current={current ? "true" : undefined} onClick={onSelect} className="flex w-0 min-w-0 flex-1 gap-2 overflow-hidden">
          {body}
        </a>
      ) : (
        <button type="button" aria-current={current ? "true" : undefined} onClick={onSelect} className="flex w-0 min-w-0 flex-1 gap-2 overflow-hidden text-left">
          {body}
        </button>
      )}
      <button type="button" aria-label={t("Scene details")} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-black/5" onClick={onInspect}>
        <Info className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function SceneRowBody({ result, cloud, aoiCloud, pairLabel }: { result: ImageryResult; cloud?: number | null; aoiCloud?: number | null; pairLabel?: string | null }) {
  const t = useT();
  const locale = useLocale();
  return (
    <>
      <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#1c1c1e] px-0.5 text-center text-[10px] text-white/70">
        {result.cardImage ? (
          // Provider thumbnails are remote and often short-lived. next/image would require a host allowlist.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={result.cardImage} alt="" className="h-full w-full object-contain" />
        ) : (
          result.catalogLink ? t("Link") : t(result.resolutionLabel)
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2 overflow-hidden">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: catalogColor(result.sourceId) }} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{result.catalogLink ? (CATALOG_BY_ID[result.sourceId]?.label ?? result.sourceName) : result.sourceName}</span>
          <span className="shrink-0 text-xs text-muted">{t(result.priceLabel)}</span>
        </span>
        <span className="mt-0.5 block min-w-0 truncate text-[13px] text-muted">
          {pairLabel ? `${shownAcquired(result.acquiredAt, result.acquiredLabel, locale)} · ${t(result.resolutionLabel)}` : shownSceneLine(result, locale, cloud, aoiCloud)}
        </span>
        {pairLabel ? (
          <span className="mt-0.5 block min-w-0 truncate text-[12px] text-muted" title={pairLabel}>
            {pairLabel}
          </span>
        ) : null}
      </span>
    </>
  );
}

function areaHrefFor(result: ImageryResult, geometry: AreaGeometry | null): string | null {
  if (!geometry || !CLIP_SOURCES.has(result.sourceId)) return null;
  const full = fullFileHref(result.assets);
  return full ? areaDownloadHref(full, geometryBBox(geometry)) : null;
}

function Detail({
  result,
  saved,
  clear,
  aoiCloud,
  areaHref,
  geometry,
  upscaling,
  upscaleNote,
  onUpscale,
  onSave,
}: {
  result: ImageryResult;
  saved: boolean;
  clear: number | null | undefined;
  aoiCloud: number | null | undefined;
  areaHref: string | null;
  geometry: AreaGeometry | null;
  upscaling: boolean;
  upscaleNote: string | null;
  onUpscale: () => void;
  onSave: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const download = result.assets.find((asset) => asset.role === "full" && (asset.downloadPath || asset.href));
  const fullHref = download?.downloadPath ?? download?.href ?? null;
  const upscale = UPSCALE_SOURCE_IDS.has(result.sourceId) ? upscaleModelFor(result.sourceId) : null;
  const account = sceneAccountLink(result);
  const footprint = result.footprint ? formatAreaKm2(areaKm2(result.footprint), locale) : null;
  const pair = shownCloudPair(result, geometry && result.sourceId === "sentinel-2" ? aoiCloud : null);
  const cloudRows: [string, string][] = pair
    ? [
        ["Cloud over your area", t(pair.area)],
        ["Cloud (whole tile)", t(pair.tile)],
      ]
    : [["Cloud", t(shownCloudLabel(result, clear, aoiCloud))]];
  const rows: [string, string][] = [
    ["Date", shownAcquired(result.acquiredAt, result.acquiredLabel, locale)],
    ["Resolution", t(result.resolutionLabel)],
    ...cloudRows,
    ...(clear != null ? [["AOI clear %", `${Math.round(clear)}%`] as [string, string]] : []),
    ["License", t(result.licenseName ?? "Not provided")],
    ["Area", footprint ?? t("Not provided")],
    ...result.extras.map((extra): [string, string] => [extra.label, t(extra.value)]),
  ];
  return (
    <div>
      {result.cardImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={result.cardImage} alt="" className="mt-3 h-36 w-full rounded-2xl bg-[#1c1c1e] object-contain" />
      ) : null}
      <dl className="mt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid min-w-0 grid-cols-[minmax(0,9.75rem)_minmax(0,1fr)] gap-2 border-t border-black/6 py-2 text-[13px]">
            <dt className="min-w-0 text-muted">{t(label)}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {result.licenseUrl || account || upscale ? (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {result.licenseUrl ? (
            <a className="inline-flex items-center gap-1 text-xs font-medium text-blue" href={result.licenseUrl} target="_blank" rel="noreferrer">
              {t("License")} <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {account ? (
            <a className="inline-flex items-center gap-1 text-xs font-medium text-blue" href={account.href} target="_blank" rel="noreferrer">
              {t(account.label)} <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {upscale ? (
            <a className="inline-flex items-center gap-1 text-xs font-medium text-blue" href={upscale.creditUrl} target="_blank" rel="noreferrer">
              {upscale.name} <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      ) : null}
      {result.warnings.map((warning) => (
        <p key={warning} className="mt-2 rounded-xl bg-[#fff8eb] px-3 py-2 text-xs text-[#8a5a00]">{t(warning)}</p>
      ))}
      <div className="mt-3 grid gap-2">
        {upscale ? (
          <div className="grid gap-1">
            <button
              type="button"
              disabled={upscaling}
              aria-busy={upscaling}
              onClick={() => {
                if (upscaling) return;
                onUpscale();
              }}
              className="inline-flex h-11 items-center justify-center rounded-full border border-black/10 text-sm font-medium disabled:opacity-50"
            >
              {t("Download 4× upscale")}
            </button>
            {upscale.id === "satlas" ? <p className="text-center text-[11px] text-muted">{t("Visual only, not reflectance")}</p> : null}
            {upscaling ? (
              <p className="inline-flex items-center justify-center gap-2 text-xs text-muted">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-black/15 border-t-black/70" aria-hidden="true" />
                {t("Creating 4× file…")}
              </p>
            ) : upscaleNote ? (
              <p className="text-center text-xs text-muted">{t(upscaleNote)}</p>
            ) : null}
          </div>
        ) : null}
        {result.sourceId === "sentinel-2" && areaHref ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <ReflectanceLinks areaHref={areaHref} />
          </div>
        ) : null}
        {result.sourceId === "hls" ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <HlsBands itemId={result.itemId} areaHref={areaHref} fullHref={areaHref ? null : fullHref} />
          </div>
        ) : result.sourceId === "sentinel-2" && areaHref ? null : result.sourceId === "sentinel-1" && !areaHref ? null : (
          <AssetLinkButton href={areaHref ?? fullHref} />
        )}
        {NDVI_ENABLED && supportsNdvi(result.sourceId) ? (
          <a className="inline-flex h-11 items-center justify-center rounded-full border border-black/10 text-sm font-medium" href={ndviDownloadHref(result.sourceId, result.itemId, geometry) ?? undefined}>
            {t("Download NDVI")}
          </a>
        ) : null}
        {result.catalogLink && result.externalUrl ? (
          <a className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-black/5 text-sm font-medium" href={result.externalUrl} target="_blank" rel="noreferrer">
            {t(result.externalLabel ?? "Open")} <ExternalLink className="h-4 w-4" />
          </a>
        ) : null}
        <button type="button" onClick={onSave} className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-black/10 text-sm font-medium">
          <Star className={cn("h-4 w-4", saved && "fill-blue text-blue")} />
          {saved ? t("Saved scene") : t("Save scene")}
        </button>
      </div>
    </div>
  );
}

function AssetLinkButton({ href }: { href: string | null }) {
  const t = useT();
  if (!href) return null;
  return (
    <PreparedDownload href={href} className="flex h-11 items-center justify-center gap-2 rounded-full bg-blue px-3 text-sm font-medium text-white">
      {t(href.includes("clip=1") ? "Download area" : "Download")}
    </PreparedDownload>
  );
}

function FavoritesList({
  favorites,
  onRestore,
  onRemove,
}: {
  favorites: Favorite[];
  onRestore: (favorite: Favorite) => void;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  if (favorites.length === 0) {
    return <p className="rounded-xl bg-black/[0.04] px-3 py-3 text-sm text-muted">{t("Nothing saved in this browser.")}</p>;
  }
  return (
    <ul className="grid gap-2">
      {favorites.map((favorite) => (
        <li key={favorite.id} className="min-w-0 overflow-hidden rounded-2xl bg-black/[0.04] px-3 py-2">
          <button type="button" className="w-full min-w-0 text-left" onClick={() => onRestore(favorite)}>
            <span className="block min-w-0 truncate text-sm font-medium">{shownFavorite(favorite, locale)}</span>
            <span className="block min-w-0 truncate text-xs text-muted">{t(favorite.subtitle)}</span>
          </button>
          <button type="button" className="mt-1 text-xs text-[#9f2d20]" onClick={() => onRemove(favorite.id)}>{t("Remove")}</button>
        </li>
      ))}
    </ul>
  );
}

function HandoffGroup({
  title,
  cards,
  shownId,
  onSelect,
  onInspect,
}: {
  title: string;
  cards: ImageryResult[];
  shownId: string | null;
  onSelect: (id: string) => void;
  onInspect: (id: string) => void;
}) {
  return (
    <div className="mt-2 min-w-0">
      <p className="text-xs font-medium text-muted">{title}</p>
      <ul className="mt-1 grid min-w-0 gap-0.5">
        {cards.map((result) => (
          <li key={result.id}>
            <SceneRow
              result={result}
              selectable={false}
              current={result.id === shownId}
              onSelect={() => onSelect(result.id)}
              onInspect={() => onInspect(result.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Preset({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={cn("inline-flex h-7 items-center rounded-full px-2 text-xs", pressed ? "bg-white shadow-sm" : "bg-black/5")}>
      {label}
    </button>
  );
}

function SelectAll({ enabledSources, onSetAllSources }: { enabledSources: string[]; onSetAllSources: (enabled: boolean) => void }) {
  const t = useT();
  const state = sourceSelection(enabledSources, SEARCHABLE_IDS);
  const checked = state === "all";
  return (
    <div className="flex h-8 min-w-0 items-center rounded-lg pr-0.5 pl-1.5">
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-none">{t("Select all")}</span>
      <span className="w-11 shrink-0" />
      <button
        type="button"
        role="checkbox"
        aria-checked={state === "some" ? "mixed" : checked}
        aria-label={t("Select all")}
        className="grid h-8 w-8 shrink-0 place-items-center"
        onClick={() => onSetAllSources(!checked)}
      >
        <span className={cn("grid h-4 w-4 place-items-center rounded border text-[10px] leading-none", state === "none" ? "border-black/20" : "border-blue bg-blue text-white")}>{checked ? "✓" : state === "some" ? "–" : ""}</span>
      </button>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="grid gap-2" aria-hidden>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-12 animate-pulse rounded-xl bg-black/5" />
      ))}
    </div>
  );
}

