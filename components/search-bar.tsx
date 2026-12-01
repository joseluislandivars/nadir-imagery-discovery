"use client";

import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { LanguageToggle, useFill, useT } from "@/components/locale";
import { interpretQuery } from "@/lib/geo";
import type { PlaceSuggestion } from "@/lib/types";

export function SearchBar({
  inputRef,
  onPlace,
  onCoordinate,
  resetKey = 0,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPlace: (place: PlaceSuggestion) => void;
  onCoordinate: (lat: number, lng: number) => void;
  resetKey?: number;
}) {
  const t = useT();
  const fill = useFill();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const chosenQuery = useRef<string | null>(null);
  const interpreted = interpretQuery(query);
  const shownMessage = interpreted.type === "invalid-coordinates" ? interpreted.message : message;

  useEffect(() => {
    if (!resetKey) return;
    abortRef.current?.abort();
    chosenQuery.current = "";
    setQuery("");
    setPlaces([]);
    setMessage(null);
    setOpen(false);
    setBusy(false);
    setActive(0);
  }, [resetKey]);

  useEffect(() => {
    if (chosenQuery.current === query) return;
    if (interpreted.type !== "text" || query.trim().length < 2) return;
    const handle = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      try {
        const response = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal });
        const body = (await response.json()) as { places?: PlaceSuggestion[]; error?: string };
        if (!response.ok) {
          setPlaces([]);
          setMessage(body.error ?? "Place search is unavailable. Try coordinates.");
          setOpen(true);
          return;
        }
        setPlaces(body.places ?? []);
        setActive(0);
        setOpen(true);
        setMessage((body.places ?? []).length === 0 ? "No matching places." : null);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setMessage("Place search is unavailable. Try coordinates.");
        setOpen(true);
      } finally {
        setBusy(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [query, interpreted.type]);

  function choosePlace(place: PlaceSuggestion) {
    chosenQuery.current = place.label;
    abortRef.current?.abort();
    setQuery(place.label);
    setPlaces([]);
    setOpen(false);
    onPlace(place);
  }

  function submit() {
    const interpreted = interpretQuery(query);
    if (interpreted.type === "coordinates") {
      setOpen(false);
      onCoordinate(interpreted.lat, interpreted.lng);
      return;
    }
    if (interpreted.type === "invalid-coordinates") return;
    const place = places[active] ?? places[0];
    if (place) choosePlace(place);
  }

  const coordinate = interpretQuery(query);
  const showCoordinates = coordinate.type === "coordinates";
  const optionCount = (showCoordinates ? 1 : 0) + places.length;
  const listOpen = open && (showCoordinates || places.length > 0 || Boolean(shownMessage));

  return (
    <div className="relative w-full">
      <div className="glass flex h-11 items-center gap-2 rounded-full px-3">
        <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        <input
          ref={inputRef}
          value={query}
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          placeholder={t("Search places or coordinates")}
          className="search-field h-full w-full bg-transparent text-[15px] outline-none placeholder:text-[#8e8e93]"
          onChange={(event) => {
            const next = event.target.value;
            chosenQuery.current = null;
            setQuery(next);
            const reading = interpretQuery(next);
            if (reading.type === "text" && next.trim().length < 2) {
              setPlaces([]);
              setMessage(null);
              setOpen(false);
              setBusy(false);
              return;
            }
            if (reading.type !== "text") {
              setPlaces([]);
              setMessage(null);
              setOpen(true);
            }
          }}
          onFocus={() => {
            if (showCoordinates || places.length > 0 || shownMessage) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((value) => Math.min(value + 1, Math.max(optionCount - 1, 0)));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((value) => Math.max(value - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              submit();
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {busy ? <span className="text-xs text-muted">{t("Searching")}</span> : null}
        <LanguageToggle />
      </div>
      {listOpen ? (
        <ul id={listId} role="listbox" className="glass absolute top-12 right-0 left-0 z-30 max-h-80 overflow-auto rounded-2xl p-1">
          {showCoordinates ? (
            <li>
              <button
                type="button"
                role="option"
                aria-selected={active === 0}
                className={`w-full rounded-xl px-3 py-2 text-left ${active === 0 ? "bg-black/5" : "hover:bg-black/5"}`}
                onMouseEnter={() => setActive(0)}
                onClick={() => {
                  if (coordinate.type === "coordinates") onCoordinate(coordinate.lat, coordinate.lng);
                  setOpen(false);
                }}
              >
                <span className="block text-sm font-medium">{t("Go to these coordinates")}</span>
                <span className="text-xs text-muted">{fill("Latitude {lat}, longitude {lng}", { lat: coordinate.lat, lng: coordinate.lng })}</span>
              </button>
            </li>
          ) : null}
          {places.map((place, index) => {
            const optionIndex = (showCoordinates ? 1 : 0) + index;
            return (
              <li key={place.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active === optionIndex}
                  className={`w-full rounded-xl px-3 py-2 text-left ${active === optionIndex ? "bg-black/5" : "hover:bg-black/5"}`}
                  onMouseEnter={() => setActive(optionIndex)}
                  onClick={() => choosePlace(place)}
                >
                  <span className="block text-sm font-medium">{place.label}</span>
                  <span className="text-xs text-muted">{place.detail}</span>
                </button>
              </li>
            );
          })}
          {shownMessage ? <li className="px-3 py-2 text-sm text-muted">{t(shownMessage)}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
