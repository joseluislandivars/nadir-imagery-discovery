"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ExternalLink, Star, X } from "lucide-react";
import { CATALOGS, CATALOG_BY_ID, catalogColor } from "@/lib/catalog";
import { favoriteHeading } from "@/lib/favorites";
import { cn } from "@/lib/cn";
import { formatAreaKm2 } from "@/lib/format";
import { areaKm2 } from "@/lib/geo";
import { buildCommercialCards } from "@/lib/commercial";
import { sceneAccountLink } from "@/lib/portals";
import { CLOUD_FREE_SOURCES, NDVI_SOURCES, flightPicks, gapLabel, parseFlightDates } from "@/lib/analysis";
import { upscaleModelFor } from "@/lib/upscale";
import { visibleScenes, withinCloudLimit } from "@/lib/view-results";
import type { AccessFilter, AreaGeometry, Favorite, ImageryResult, ResultSort, SourceStatus } from "@/lib/types";
import { Slider } from "@/components/ui/slider";

export function ResultsPanel({
  mode,
  status,
  error,
  results,
  sources,
  selectedId,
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
  onAccess,
  onSort,
  onSourceFocus,
  onDates,
  onCloud,
  onToggleSource,
  onToggleFootprints,
  onSaveResult,
  onSaveArea,
  onRemoveFavorite,
  onRestoreFavorite,
  onOpenSources,
  areaSaved,
  clearById,
  ndviById,
  flightText,
  flightWindow,
  onFlightText,
  onFlightWindow,
  ndviOn,
  onToggleNdvi,
  compareArmed,
  onCompare,
  onChartSelect,
}: {
  mode: "results" | "favorites";
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  results: ImageryResult[];
  sources: SourceStatus[];
  selectedId: string | null;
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
  onAccess: (value: AccessFilter) => void;
  onSort: (value: ResultSort) => void;
  onSourceFocus: (id: string | null) => void;
  onDates: (dates: { from: string; to: string }) => void;
  onCloud: (value: number, committed: boolean) => void;
  onToggleSource: (id: string) => void;
  onToggleFootprints: () => void;
  onSaveResult: (result: ImageryResult) => void;
  onSaveArea: () => void;
  onRemoveFavorite: (id: string) => void;
  onRestoreFavorite: (favorite: Favorite) => void;
  onOpenSources: () => void;
  areaSaved: boolean;
  clearById: Record<string, number | null | undefined>;
  ndviById: Record<string, number | null | undefined>;
  flightText: string;
  flightWindow: number;
  onFlightText: (value: string) => void;
  onFlightWindow: (value: number) => void;
  ndviOn: boolean;
  onToggleNdvi: () => void;
  compareArmed: boolean;
  onCompare: () => void;
  onChartSelect: (id: string) => void;
}) {
  const handoffs = buildCommercialCards({ center, zoom, geometry, from: dates.from, to: dates.to });
  const selectedCandidate =
    results.find((result) => result.id === selectedId) ??
    handoffs.find((result) => result.id === selectedId) ??
    null;
  const flights = parseFlightDates(flightText);
  const selected = selectedCandidate && withinCloudLimit(selectedCandidate, cloud, clearById[selectedCandidate.id]) ? selectedCandidate : null;
  const cloudScenes = visibleScenes(results, access, sourceFocus, sort, cloud, clearById);
  const picks = flights.length ? flightPicks(cloudScenes, flights, flightWindow, clearById, cloud) : [];
  const gapById = new Map<string, number>();
  for (const pick of picks) {
    const current = gapById.get(pick.resultId);
    if (current == null || Math.abs(pick.gapDays) < Math.abs(current)) gapById.set(pick.resultId, pick.gapDays);
  }
  const pickedIds = new Set(picks.map((pick) => pick.resultId));
  const scenes = flights.length ? cloudScenes.filter((result) => pickedIds.has(result.id)).sort((a, b) => Math.abs(gapById.get(a.id) ?? 99) - Math.abs(gapById.get(b.id) ?? 99)) : cloudScenes;
  const ndviPoints = geometry
    ? cloudScenes
        .filter((result) => NDVI_SOURCES.has(result.sourceId) && ndviById[result.id] != null)
        .map((result) => ({ id: result.id, at: result.acquiredAt ? Date.parse(result.acquiredAt) : 0, ndvi: ndviById[result.id] as number }))
        .filter((point) => Number.isFinite(point.at) && Number.isFinite(point.ndvi))
        .sort((a, b) => a.at - b.at)
    : [];
  const cloudOff = CLOUD_FREE_SOURCES.has(sourceFocus ?? "");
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
    <aside className="glass pointer-events-auto flex h-[min(62dvh,560px)] w-full flex-col overflow-hidden rounded-3xl md:h-full md:max-h-none md:w-[400px]">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        {mode === "results" && selected ? (
          <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-black/5" onClick={() => onSelect(null)} aria-label="Back to results">
            <ChevronLeft className="h-4 w-4" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold tracking-tight">
            {mode === "favorites" ? "Favorites" : selected ? selected.sourceName : "Imagery"}
          </h2>
          <p className="truncate text-xs text-muted">
            {mode === "favorites"
              ? "Saved in this browser only."
              : selected
                ? selected.providerName
                : areaLabel ?? "Public catalogs for this area"}
          </p>
        </div>
        <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-black/5" onClick={onClose} aria-label="Close panel">
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {mode === "favorites" ? (
          <FavoritesList favorites={favorites} onRestore={onRestoreFavorite} onRemove={onRemoveFavorite} />
        ) : selected ? (
          <Detail
            result={selected}
            saved={favorites.some((favorite) => favorite.result?.id === selected.id)}
            clear={clearById[selected.id]}
            gap={gapById.has(selected.id) ? gapLabel(gapById.get(selected.id) ?? 0) : null}
            ndviOn={ndviOn}
            compareArmed={compareArmed}
            geometry={geometry}
            onToggleNdvi={onToggleNdvi}
            onCompare={onCompare}
            onSave={() => onSaveResult(selected)}
          />
        ) : (
          <>
            <div className="grid grid-cols-3 rounded-xl bg-black/5 p-0.5 text-sm" role="radiogroup" aria-label="Cost">
              {(["all", "free", "paid"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={access === value}
                  className={cn("h-8 rounded-[10px] capitalize", access === value && "bg-white shadow-sm")}
                  onClick={() => onAccess(value)}
                >
                  {value}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              <Preset label="90 days" onClick={() => onDates(rangeDays(90))} />
              <Preset label="1 year" onClick={() => onDates(rangeYears(1))} />
              <Preset label="3 years" onClick={() => onDates(rangeYears(3))} />
              <Preset label="5 years" onClick={() => onDates(rangeYears(5))} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs text-muted">
                From
                <input type="date" value={draftDates.from} max={draftDates.to} onChange={(event) => { if (event.target.value) editDates({ ...draftDates, from: event.target.value }); }} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
              <label className="text-xs text-muted">
                To
                <input type="date" value={draftDates.to} min={draftDates.from} onChange={(event) => { if (event.target.value) editDates({ ...draftDates, to: event.target.value }); }} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
            </div>
            <label className={cn("mt-3 block text-xs text-muted", cloudOff && "pointer-events-none opacity-40")}>
              Cloud cover up to {cloud}%
              <Slider
                thumbLabel="Maximum cloud cover"
                value={[cloud]}
                min={0}
                max={100}
                step={5}
                disabled={cloudOff}
                onValueChange={(value) => onCloud(value[0] ?? cloud, false)}
                onValueCommit={(value) => onCloud(value[0] ?? cloud, true)}
                className="mt-2"
              />
            </label>
            <div className="mt-3 grid grid-cols-[1fr_4.5rem] gap-2">
              <label className="text-xs text-muted">
                Flights
                <input value={flightText} onChange={(event) => onFlightText(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
              <label className="text-xs text-muted">
                ± days
                <input type="number" min={0} max={30} value={flightWindow} onChange={(event) => onFlightWindow(Number(event.target.value))} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
            </div>
            <input aria-label="Flight date" type="date" onChange={(event) => { if (event.target.value) onFlightText(flightText ? `${flightText}, ${event.target.value}` : event.target.value); event.currentTarget.value = ""; }} className="mt-2 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
            {ndviPoints.length > 0 ? <NdviChart points={ndviPoints} onSelect={onChartSelect} /> : null}
            <div className="mt-3 flex items-center gap-2">
              <label className="text-xs text-muted">
                Sort
                <select value={sort} onChange={(event) => onSort(event.target.value as ResultSort)} className="mt-1 h-9 rounded-lg border border-black/10 bg-white px-2 text-sm text-ink">
                  <option value="newest">Date, newest</option>
                  <option value="sharpest">Resolution, finest</option>
                  <option value="clearest">Cloud cover, clearest</option>
                </select>
              </label>
              <button type="button" className="ml-auto text-xs font-medium text-blue" onClick={onSaveArea} disabled={!center}>
                {areaSaved ? "Area saved" : "Save area"}
              </button>
            </div>
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-medium text-muted">Sources</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showFootprints}
                  className={cn("text-xs font-medium", showFootprints ? "text-blue" : "text-muted")}
                  onClick={onToggleFootprints}
                >
                  Show footprints
                </button>
              </div>
              <div className="grid gap-1">
                {CATALOGS.filter((catalog) => catalog.searchable).map((catalog) => {
                  const statusRow = sources.find((source) => source.id === catalog.id);
                  const count = scenes.filter((result) => result.sourceId === catalog.id).length;
                  const enabled = enabledSources.includes(catalog.id);
                  return (
                    <div
                      key={catalog.id}
                      className={cn("flex items-center gap-2 rounded-xl px-2 py-1.5", sourceFocus === catalog.id && "bg-black/5")}
                    >
                      <button
                        type="button"
                        onClick={() => onSourceFocus(sourceFocus === catalog.id ? null : catalog.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: catalog.color, opacity: enabled ? 1 : 0.3 }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium">{catalog.label}</span>
                        </span>
                        <span className="text-xs text-muted">{statusRow?.status === "error" ? "Error" : count}</span>
                      </button>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={enabled}
                        aria-label={`Search ${catalog.label}`}
                        className={cn("grid h-4 w-4 place-items-center rounded border text-[10px]", enabled ? "border-blue bg-blue text-white" : "border-black/20")}
                        onClick={() => onToggleSource(catalog.id)}
                      >
                        {enabled ? "✓" : ""}
                      </button>
                    </div>
                  );
                })}
              </div>
              {sources.filter((source) => source.status === "error").map((source) => (
                <p key={source.id} className="mt-2 rounded-xl bg-[#fff4f2] px-2 py-1.5 text-xs text-[#9f2d20]">
                  {CATALOG_BY_ID[source.id]?.label ?? source.id}: {source.message}
                </p>
              ))}
              {sources.filter((source) => source.message && source.status === "ok").map((source) => (
                <p key={source.id} className="mt-1 text-[11px] text-muted">{CATALOG_BY_ID[source.id]?.label}: {source.message}</p>
              ))}
            </div>
            <div className="mt-3">
              {status === "loading" ? <Skeleton /> : null}
              {status === "error" && error ? <p className="rounded-xl bg-[#fff4f2] px-3 py-2 text-sm text-[#9f2d20]">{error}</p> : null}
              {status !== "loading" && !error && access !== "paid" && scenes.length === 0 ? (
                <p className="rounded-xl bg-black/[0.04] px-3 py-3 text-sm text-muted">
                  No scenes. Widen the dates or the area.
                </p>
              ) : null}
              <ul className="grid gap-1">
                {scenes.map((result) => (
                  <li key={result.id}>
                    <SceneRow result={result} onSelect={() => onSelect(result.id)} />
                  </li>
                ))}
              </ul>
              {accountCards.length > 0 ? (
                <HandoffGroup title="Portals" cards={accountCards} onSelect={onSelect} />
              ) : null}
              {quoteCards.length > 0 ? (
                <HandoffGroup title="Quotes" cards={quoteCards} onSelect={onSelect} />
              ) : null}
              <button type="button" className="mt-3 text-xs font-medium text-blue" onClick={onOpenSources}>
                About
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

function SceneRow({ result, onSelect }: { result: ImageryResult; onSelect: () => void }) {
  const className = "flex w-full gap-3 rounded-2xl px-1 py-2 text-left hover:bg-black/5";
  const quoteHref = result.priceKind === "quote" ? result.externalUrl : null;
  if (quoteHref) {
    return (
      <a href={quoteHref} target="_blank" rel="noreferrer" onClick={onSelect} className={className}>
        <SceneRowBody result={result} />
      </a>
    );
  }
  return (
    <button type="button" onClick={onSelect} className={className}>
      <SceneRowBody result={result} />
    </button>
  );
}

function SceneRowBody({ result }: { result: ImageryResult }) {
  return (
    <>
      <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#1c1c1e] text-[10px] text-white/70">
        {result.cardImage ? (
          // Provider thumbnails are remote and often short-lived. next/image would require a host allowlist.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={result.cardImage} alt="" className="h-full w-full object-contain" />
        ) : (
          result.catalogLink ? "Link" : result.resolutionLabel
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: catalogColor(result.sourceId) }} />
          <span className="truncate text-sm font-medium">{result.catalogLink ? (CATALOG_BY_ID[result.sourceId]?.label ?? result.sourceName) : result.sourceName}</span>
          <span className="ml-auto shrink-0 text-xs text-muted">{result.priceLabel}</span>
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">
          {result.catalogLink ? "Not searched" : `${result.acquiredLabel} · ${result.resolutionLabel}${result.cloudCover == null ? "" : ` · ${result.cloudLabel}`}`}
        </span>
      </span>
    </>
  );
}

function Detail({
  result,
  saved,
  clear,
  gap,
  ndviOn,
  compareArmed,
  geometry,
  onToggleNdvi,
  onCompare,
  onSave,
}: {
  result: ImageryResult;
  saved: boolean;
  clear: number | null | undefined;
  gap: string | null;
  ndviOn: boolean;
  compareArmed: boolean;
  geometry: AreaGeometry | null;
  onToggleNdvi: () => void;
  onCompare: () => void;
  onSave: () => void;
}) {
  const download = result.assets.find((asset) => asset.role === "full" && (asset.downloadPath || asset.href));
  const upscale = upscaleModelFor(result.sourceId);
  const [upscalingId, setUpscalingId] = useState<string | null>(null);
  const upscaling = upscalingId === result.id;
  const account = sceneAccountLink(result);
  const footprint = result.footprint ? formatAreaKm2(areaKm2(result.footprint)) : null;
  const rows: [string, string][] = [
    ["Date", result.acquiredLabel],
    ["Resolution", result.resolutionLabel],
    ["Cloud", result.cloudLabel],
    ...(clear != null ? [["AOI clear %", `${Math.round(clear)}%`] as [string, string]] : []),
    ...(gap ? [["Date gap", gap] as [string, string]] : []),
    ["License", result.licenseName ?? "Not provided"],
    ["Area", footprint ?? "Not provided"],
    ...result.extras.map((extra): [string, string] => [extra.label, extra.value]),
  ];
  return (
    <div>
      {result.cardImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={result.cardImage} alt="" className="mt-3 h-36 w-full rounded-2xl bg-[#1c1c1e] object-contain" />
      ) : null}
      <dl className="mt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[9.75rem_1fr] gap-2 border-t border-black/6 py-2 text-[13px]">
            <dt className="text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {result.licenseUrl || account ? (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {result.licenseUrl ? (
            <a className="inline-flex items-center gap-1 text-xs font-medium text-blue" href={result.licenseUrl} target="_blank" rel="noreferrer">
              License <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {account ? (
            <a className="inline-flex items-center gap-1 text-xs font-medium text-blue" href={account.href} target="_blank" rel="noreferrer">
              {account.label} <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      ) : null}
      {result.warnings.map((warning) => (
        <p key={warning} className="mt-2 rounded-xl bg-[#fff8eb] px-3 py-2 text-xs text-[#8a5a00]">{warning}</p>
      ))}
      <div className="mt-3 grid gap-2">
        {NDVI_SOURCES.has(result.sourceId) ? (
          <button type="button" aria-pressed={ndviOn} onClick={onToggleNdvi} className={cn("inline-flex h-10 items-center justify-center rounded-full border border-black/10 text-sm font-medium", ndviOn && "border-blue text-blue")}>
            NDVI
          </button>
        ) : null}
        <button type="button" aria-pressed={compareArmed} onClick={onCompare} className={cn("inline-flex h-10 items-center justify-center rounded-full border border-black/10 text-sm font-medium", compareArmed && "border-blue text-blue")}>
          Compare
        </button>
        {upscale ? (
          <div className="grid gap-1">
            <button
              type="button"
              disabled={upscaling}
              aria-busy={upscaling}
              onClick={() => {
                if (upscaling) return;
                const sceneId = result.id;
                setUpscalingId(sceneId);
                void fetch("/api/imagery/upscale", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ source: result.sourceId, item: result.itemId, geometry }),
                })
                  .then(async (response) => {
                    if (!response.ok) return;
                    const blob = await response.blob();
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
                    link.href = url;
                    link.download = match?.[1] || "scene-x4.tif";
                    link.click();
                    URL.revokeObjectURL(url);
                  })
                  .catch(() => undefined)
                  .finally(() => setUpscalingId((current) => (current === sceneId ? null : current)));
              }}
              className="inline-flex h-10 items-center justify-center rounded-full border border-black/10 text-sm font-medium disabled:opacity-50"
            >
              4× upscale
            </button>
            <a className="text-center text-[11px] text-blue" href={upscale.creditUrl} target="_blank" rel="noreferrer">
              {upscale.name}
            </a>
          </div>
        ) : null}
        {download ? <AssetLinkButton asset={download} /> : null}
        {result.catalogLink && result.externalUrl ? (
          <a className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-black/5 text-sm font-medium" href={result.externalUrl} target="_blank" rel="noreferrer">
            {result.externalLabel ?? "Open"} <ExternalLink className="h-4 w-4" />
          </a>
        ) : null}
        <button type="button" onClick={onSave} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-black/10 text-sm font-medium">
          <Star className={cn("h-4 w-4", saved && "fill-blue text-blue")} />
          {saved ? "Saved scene" : "Save scene"}
        </button>
      </div>
    </div>
  );
}

function NdviChart({ points, onSelect }: { points: { id: string; at: number; ndvi: number }[]; onSelect: (id: string) => void }) {
  const width = 320;
  const height = 96;
  const min = Math.min(...points.map((point) => point.ndvi), 0);
  const max = Math.max(...points.map((point) => point.ndvi), 0.1);
  const xOf = (index: number) => (points.length === 1 ? width / 2 : (index / (points.length - 1)) * (width - 16) + 8);
  const yOf = (value: number) => height - 12 - ((value - min) / (max - min || 1)) * (height - 24);
  const line = points.map((point, index) => `${xOf(index)},${yOf(point.ndvi)}`).join(" ");
  return (
    <div className="mt-3">
      <p className="text-xs text-muted">NDVI</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-1 h-24 w-full">
        <polyline points={line} fill="none" stroke="#1d1d1f" strokeWidth="1.5" />
        {points.map((point, index) => (
          <circle key={point.id} cx={xOf(index)} cy={yOf(point.ndvi)} r="5" fill="#0071e3" className="cursor-pointer" onClick={() => onSelect(point.id)} />
        ))}
      </svg>
    </div>
  );
}

function AssetLinkButton({ asset }: { asset: ImageryResult["assets"][number] }) {
  const href = asset.downloadPath ?? asset.href;
  if (!href) return null;
  return (
    <a href={href} download className="flex h-10 items-center justify-center rounded-full bg-blue px-3 text-sm font-medium text-white">
      Download
    </a>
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
  if (favorites.length === 0) {
    return <p className="rounded-xl bg-black/[0.04] px-3 py-3 text-sm text-muted">Nothing saved in this browser.</p>;
  }
  return (
    <ul className="grid gap-2">
      {favorites.map((favorite) => (
        <li key={favorite.id} className="rounded-2xl bg-black/[0.04] px-3 py-2">
          <button type="button" className="w-full text-left" onClick={() => onRestore(favorite)}>
            <span className="block text-sm font-medium">{favoriteHeading(favorite)}</span>
            <span className="block text-xs text-muted">{favorite.subtitle}</span>
          </button>
          <button type="button" className="mt-1 text-xs text-[#9f2d20]" onClick={() => onRemove(favorite.id)}>Remove</button>
        </li>
      ))}
    </ul>
  );
}

function HandoffGroup({
  title,
  cards,
  onSelect,
}: {
  title: string;
  cards: ImageryResult[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="mt-4">
      <p className="text-xs font-medium text-muted">{title}</p>
      <ul className="mt-2 grid gap-1">
        {cards.map((result) => (
          <li key={result.id}>
            <SceneRow result={result} onSelect={() => onSelect(result.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Preset({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-7 rounded-full bg-black/5 px-2.5 text-xs">
      {label}
    </button>
  );
}

function Skeleton() {
  return (
    <div className="grid gap-2" aria-hidden>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-16 animate-pulse rounded-2xl bg-black/5" />
      ))}
    </div>
  );
}

function rangeDays(days: number): { from: string; to: string } {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

function rangeYears(years: number): { from: string; to: string } {
  const end = new Date();
  const start = new Date(Date.UTC(end.getUTCFullYear() - years, end.getUTCMonth(), end.getUTCDate()));
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
