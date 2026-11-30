"use client";

import { ChevronLeft, ExternalLink, Star, X } from "lucide-react";
import { CATALOGS, CATALOG_BY_ID, catalogColor } from "@/lib/catalog";
import { cn } from "@/lib/cn";
import { formatAreaKm2, formatBytes } from "@/lib/format";
import { areaKm2 } from "@/lib/geo";
import { buildCommercialCards } from "@/lib/commercial";
import { sceneAccountLink } from "@/lib/portals";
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
  pointSearch,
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
  pointSearch: boolean;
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
}) {
  const handoffs = buildCommercialCards({ center, zoom, geometry, from: dates.from, to: dates.to });
  const selectedCandidate =
    results.find((result) => result.id === selectedId) ??
    handoffs.find((result) => result.id === selectedId) ??
    null;
  const selected = selectedCandidate && withinCloudLimit(selectedCandidate, cloud) ? selectedCandidate : null;
  const scenes = visibleScenes(results, access, sourceFocus, sort, cloud, { geometry, point: pointSearch });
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
                <input type="date" value={dates.from} max={dates.to} onChange={(event) => { if (event.target.value) onDates({ ...dates, from: event.target.value }); }} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
              <label className="text-xs text-muted">
                To
                <input type="date" value={dates.to} min={dates.from} onChange={(event) => { if (event.target.value) onDates({ ...dates, to: event.target.value }); }} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" />
              </label>
            </div>
            <label className="mt-3 block text-xs text-muted">
              Cloud cover up to {cloud}%
              <Slider
                thumbLabel="Maximum cloud cover"
                value={[cloud]}
                min={0}
                max={100}
                step={5}
                onValueChange={(value) => onCloud(value[0] ?? cloud, false)}
                onValueCommit={(value) => onCloud(value[0] ?? cloud, true)}
                className="mt-2"
              />
            </label>
            <div className="mt-3 flex items-center gap-2">
              <label className="text-xs text-muted">
                Sort
                <select value={sort} onChange={(event) => onSort(event.target.value as ResultSort)} className="mt-1 h-9 rounded-lg border border-black/10 bg-white px-2 text-sm text-ink">
                  <option value="newest">Date, newest</option>
                  <option value="sharpest">Resolution, finest</option>
                  <option value="overlap">Overlap</option>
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
                  const count = results.filter((result) => result.sourceId === catalog.id && withinCloudLimit(result, cloud)).length;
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
              {status !== "loading" && access !== "paid" && scenes.length === 0 ? (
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

function Detail({ result, saved, onSave }: { result: ImageryResult; saved: boolean; onSave: () => void }) {
  const full = result.assets.filter((asset) => asset.role === "full");
  const account = sceneAccountLink(result);
  const footprint = result.footprint ? formatAreaKm2(areaKm2(result.footprint)) : null;
  const rows: [string, string][] = [
    ["Date", result.acquiredLabel],
    ["Resolution", result.resolutionLabel],
    ["Cloud", result.cloudLabel],
    ["License", result.licenseName ?? "Not provided"],
    ["Area", footprint ?? "Not provided"],
  ];
  return (
    <div>
      {result.cardImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={result.cardImage} alt="" className="mt-3 h-36 w-full rounded-2xl bg-[#1c1c1e] object-contain" />
      ) : null}
      <dl className="mt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[112px_1fr] gap-2 border-t border-black/6 py-2 text-[13px]">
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
      {result.extras.map((extra) => (
        <p key={extra.label} className="mt-2 text-xs text-muted"><span className="text-ink">{extra.label}. </span>{extra.value}</p>
      ))}
      {result.warnings.map((warning) => (
        <p key={warning} className="mt-2 rounded-xl bg-[#fff8eb] px-3 py-2 text-xs text-[#8a5a00]">{warning}</p>
      ))}
      <div className="mt-3 grid gap-2">
        {full[0] ? <AssetLinkButton asset={full[0]} primary /> : null}
        {full.slice(1).map((asset) => <AssetLinkButton key={asset.id} asset={asset} />)}
        {result.externalUrl ? (
          <a className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-black/5 text-sm font-medium" href={result.externalUrl} target="_blank" rel="noreferrer">
            {result.catalogLink ? (result.externalLabel ?? "Open") : "Catalog"} <ExternalLink className="h-4 w-4" />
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

function AssetLinkButton({
  asset,
  primary = false,
}: {
  asset: ImageryResult["assets"][number];
  primary?: boolean;
}) {
  const href = asset.href ?? asset.downloadPath;
  if (!href) return null;
  const size = formatBytes(asset.sizeBytes);
  const label = primary ? "Download" : asset.title;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium",
        primary ? "bg-blue text-white" : "bg-black/5 text-ink",
      )}
    >
      {label}{size && !primary ? ` · ${size}` : ""}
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
            <span className="block text-sm font-medium">{favorite.title}</span>
            <span className="block text-xs text-muted">{favorite.kind} · {favorite.subtitle}</span>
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
