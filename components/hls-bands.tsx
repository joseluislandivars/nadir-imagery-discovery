"use client";

import { useState } from "react";
import { emptyHlsExtras, hlsHref, hlsKind, type HlsExtras } from "@/lib/hls";

export function HlsBands({
  itemId,
  areaHref,
  fullHref,
  dense = false,
}: {
  itemId: string;
  areaHref: string | null;
  fullHref: string | null;
  dense?: boolean;
}) {
  const kind = hlsKind(itemId);
  const [extras, setExtras] = useState<HlsExtras>(emptyHlsExtras);
  const link = dense
    ? "inline-flex h-7 items-center bg-transparent p-0 text-[11px] font-medium leading-none text-blue"
    : "inline-flex h-11 items-center bg-transparent p-0 text-sm font-medium leading-none text-blue";
  const toggle = (key: keyof HlsExtras) => setExtras((current) => ({ ...current, [key]: !current[key] }));
  const area = hlsHref(areaHref, extras);
  const full = hlsHref(fullHref, extras);
  const options: { key: keyof HlsExtras; label: string }[] =
    kind === "L30"
      ? [
          { key: "coastal", label: "Coastal" },
          { key: "cirrus", label: "Cirrus" },
          { key: "fmask", label: "Fmask" },
          { key: "thermal", label: "Thermal" },
        ]
      : [
          { key: "coastal", label: "Coastal" },
          { key: "rededge", label: "Red edge" },
          { key: "vapor", label: "Water vapor" },
          { key: "cirrus", label: "Cirrus" },
          { key: "fmask", label: "Fmask" },
        ];
  return (
    <>
      {options.map((option) => (
        <button key={option.key} type="button" aria-pressed={extras[option.key]} className={link} onClick={() => toggle(option.key)}>
          {option.label}
        </button>
      ))}
      {area ? (
        <a className={link} href={area} download>
          Download area
        </a>
      ) : null}
      {full ? (
        <a className={link} href={full} download>
          {area ? "Download full scene" : "Download"}
        </a>
      ) : null}
      {extras.fmask && areaHref ? (
        <a className={link} href={hlsHref(areaHref, extras, "fmask") ?? undefined} download>
          Fmask
        </a>
      ) : null}
      {extras.fmask && fullHref && !areaHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "fmask") ?? undefined} download>
          Fmask
        </a>
      ) : null}
      {extras.fmask && areaHref && fullHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "fmask") ?? undefined} download>
          Fmask full
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && areaHref ? (
        <a className={link} href={hlsHref(areaHref, extras, "thermal") ?? undefined} download>
          Thermal
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && fullHref && !areaHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "thermal") ?? undefined} download>
          Thermal
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && areaHref && fullHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "thermal") ?? undefined} download>
          Thermal full
        </a>
      ) : null}
    </>
  );
}
