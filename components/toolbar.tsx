"use client";

import {
  Crosshair,
  FileUp,
  Layers,
  LocateFixed,
  Minus,
  Pentagon,
  Plus,
  Ruler,
  Share,
  Star,
} from "lucide-react";
import { useRef, useState } from "react";
import { BASEMAP_LABELS } from "@/components/map/basemaps";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useT } from "@/components/locale";
import { cn } from "@/lib/cn";
import { AREA_UNITS, DISTANCE_UNITS, type AreaUnit, type DistanceUnit, type MeasureMode } from "@/lib/measure";
import type { BasemapId } from "@/lib/types";

export function Toolbar({
  basemap,
  drawMode,
  onZoomIn,
  onZoomOut,
  onLocate,
  onBasemap,
  onToggleDraw,
  measureOpen,
  measureMode,
  distanceUnit,
  areaUnit,
  measureReadout,
  onToggleMeasure,
  onMeasureMode,
  onDistanceUnit,
  onAreaUnit,
  onMeasureClear,
  onFile,
  onCoordinates,
  onFavorites,
  onShare,
}: {
  basemap: BasemapId;
  drawMode: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLocate: () => void;
  onBasemap: (id: BasemapId) => void;
  onToggleDraw: () => void;
  measureOpen: boolean;
  measureMode: MeasureMode;
  distanceUnit: DistanceUnit;
  areaUnit: AreaUnit;
  measureReadout: string | null;
  onToggleMeasure: () => void;
  onMeasureMode: (mode: MeasureMode) => void;
  onDistanceUnit: (unit: DistanceUnit) => void;
  onAreaUnit: (unit: AreaUnit) => void;
  onMeasureClear: () => void;
  onFile: (file: File) => void;
  onCoordinates: (lat: number, lng: number) => void;
  onFavorites: () => void;
  onShare: () => void;
}) {
  const t = useT();
  return (
    <div className="pointer-events-auto relative flex w-full flex-row flex-wrap items-start gap-2 md:w-max md:flex-col">
      <Group>
        <Tool label={t("Zoom in")} onClick={onZoomIn}><Plus className="h-4 w-4" /></Tool>
        <Tool label={t("Zoom out")} onClick={onZoomOut}><Minus className="h-4 w-4" /></Tool>
        <Tool label={t("Find my location")} onClick={onLocate}><LocateFixed className="h-4 w-4" /></Tool>
      </Group>
      <Group>
        <BasemapButton basemap={basemap} onBasemap={onBasemap} />
        <Tool label={drawMode ? t("Cancel drawing") : t("Draw a search area")} pressed={drawMode} onClick={onToggleDraw}>
          <Pentagon className="h-4 w-4" />
        </Tool>
        <Tool label={t("Measure")} pressed={measureOpen} onClick={onToggleMeasure}>
          <Ruler className="h-4 w-4" />
        </Tool>
        <UploadButton onFile={onFile} />
        <CoordinateButton onCoordinates={onCoordinates} />
      </Group>
      <Group>
        <Tool label={t("Favorites")} onClick={onFavorites}><Star className="h-4 w-4" /></Tool>
        <Tool label={t("Share")} onClick={onShare}><Share className="h-4 w-4" /></Tool>
      </Group>
      {measureOpen ? (
        <div className="glass relative z-20 w-full rounded-2xl p-2 md:absolute md:top-0 md:left-full md:ml-2 md:w-56">
          <div className="grid grid-cols-3 gap-1">
            {(["distance", "area", "point"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={measureMode === mode}
                onClick={() => onMeasureMode(mode)}
                className={cn("h-8 rounded-full text-sm font-medium", measureMode === mode ? "bg-blue/10 text-blue" : "bg-black/5")}
              >
                {t(mode === "distance" ? "Distance" : mode === "area" ? "Area" : "Point")}
              </button>
            ))}
          </div>
          {measureMode !== "point" ? (
            <label className="mt-2 block text-xs text-muted">
              {t(measureMode === "area" ? "Area" : "Distance")}
              <select
                value={measureMode === "area" ? areaUnit : distanceUnit}
                onChange={(event) => {
                  if (measureMode === "area") onAreaUnit(event.target.value as AreaUnit);
                  else onDistanceUnit(event.target.value as DistanceUnit);
                }}
                className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink"
              >
                {(measureMode === "area" ? AREA_UNITS : DISTANCE_UNITS).map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.label}</option>
                ))}
              </select>
            </label>
          ) : null}
          {measureMode === "area" ? (
            <label className="mt-2 block text-xs text-muted">
              {t("Perimeter")}
              <select value={distanceUnit} onChange={(event) => onDistanceUnit(event.target.value as DistanceUnit)} className="mt-1 h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm text-ink">
                {DISTANCE_UNITS.map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.label}</option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="whitespace-pre text-sm font-medium leading-snug">{measureReadout ? t(measureReadout) : null}</span>
            <button type="button" className="shrink-0 bg-transparent p-0 text-sm leading-none text-muted" onClick={onMeasureClear}>{t("Clear")}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Group({ children }: { children: React.ReactNode }) {
  return <div className="glass flex h-10 w-max shrink-0 items-center self-start overflow-hidden rounded-2xl md:h-auto md:w-10 md:flex-col">{children}</div>;
}

function Tool({
  label,
  children,
  onClick,
  pressed = false,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          "grid h-10 w-10 place-items-center text-ink hover:bg-black/5",
          pressed && "bg-blue/10 text-blue",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function BasemapButton({ basemap, onBasemap }: { basemap: BasemapId; onBasemap: (id: BasemapId) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip label={t("Map style")}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={t("Map style")} className="grid h-10 w-10 place-items-center hover:bg-black/5">
            <Layers className="h-4 w-4" />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        align="start"
        className="w-40"
        onEscapeKeyDown={() => setOpen(false)}
        onPointerDownOutside={() => setOpen(false)}
        onInteractOutside={() => setOpen(false)}
      >
        <div className="grid" role="menu">
          {BASEMAP_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={basemap === item.id}
              onClick={() => {
                onBasemap(item.id);
                setOpen(false);
              }}
              className={cn("rounded-lg px-2 py-1.5 text-left text-sm", basemap === item.id && "bg-black/5 font-medium")}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function UploadButton({ onFile }: { onFile: (file: File) => void }) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip label={t("Upload an area")}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={t("Upload an area")} className="grid h-10 w-10 place-items-center hover:bg-black/5">
            <FileUp className="h-4 w-4" />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" className="w-80">
        <p className="text-sm font-medium">{t("Boundary")}</p>
        <p className="mt-1 text-xs text-muted">{t("GeoJSON, KML, KMZ, or zipped shapefile.")}</p>
        <button
          type="button"
          className="mt-3 h-9 w-full rounded-full bg-blue text-sm font-medium text-white"
          onClick={() => inputRef.current?.click()}
        >
          {t("Choose file")}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".geojson,.json,.kml,.kmz,.zip,application/json,application/geo+json,application/zip"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setError(null);
            setOpen(false);
            try {
              onFile(file);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "The file could not be used.");
            }
          }}
        />
        {error ? <p className="mt-2 text-xs text-[#b42318]">{t(error)}</p> : null}
      </PopoverContent>
    </Popover>
  );
}

function CoordinateButton({ onCoordinates }: { onCoordinates: (lat: number, lng: number) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip label={t("Enter coordinates")}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={t("Enter coordinates")} className="grid h-10 w-10 place-items-center hover:bg-black/5">
            <Crosshair className="h-4 w-4" />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" className="w-72">
        <p className="text-sm font-medium">{t("Latitude and longitude")}</p>
        <form
          className="mt-2 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const latitude = Number(lat);
            const longitude = Number(lng);
            if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) {
              setError("Latitude must be a number from -90 to 90.");
              return;
            }
            if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) {
              setError("Longitude must be a number from -180 to 180.");
              return;
            }
            setError(null);
            setOpen(false);
            onCoordinates(latitude, longitude);
          }}
        >
          <label className="grid gap-1 text-xs text-muted">
            {t("Latitude")}
            <input value={lat} onChange={(event) => setLat(event.target.value)} inputMode="decimal" className="h-9 rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" placeholder="37.7749" />
          </label>
          <label className="grid gap-1 text-xs text-muted">
            {t("Longitude")}
            <input value={lng} onChange={(event) => setLng(event.target.value)} inputMode="decimal" className="h-9 rounded-lg border border-black/10 bg-white px-2 text-sm text-ink" placeholder="-122.4194" />
          </label>
          {error ? <p className="text-xs text-[#b42318]">{t(error)}</p> : null}
          <button type="submit" className="h-9 rounded-full bg-blue text-sm font-medium text-white">{t("Go")}</button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
