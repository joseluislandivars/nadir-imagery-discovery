"use client";

import { useState } from "react";
import { useT } from "@/components/locale";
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
  const t = useT();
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
          {t(option.label)}
        </button>
      ))}
      {area ? (
        <a className={link} href={area} download>
          {t("Download area")}
        </a>
      ) : null}
      {full ? (
        <a className={link} href={full} download>
          {t(area ? "Download full scene" : "Download")}
        </a>
      ) : null}
      {extras.fmask && areaHref ? (
        <a className={link} href={hlsHref(areaHref, extras, "fmask") ?? undefined} download>
          {t("Fmask")}
        </a>
      ) : null}
      {extras.fmask && fullHref && !areaHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "fmask") ?? undefined} download>
          {t("Fmask")}
        </a>
      ) : null}
      {extras.fmask && areaHref && fullHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "fmask") ?? undefined} download>
          {t("Fmask full")}
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && areaHref ? (
        <a className={link} href={hlsHref(areaHref, extras, "thermal") ?? undefined} download>
          {t("Thermal")}
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && fullHref && !areaHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "thermal") ?? undefined} download>
          {t("Thermal")}
        </a>
      ) : null}
      {kind === "L30" && extras.thermal && areaHref && fullHref ? (
        <a className={link} href={hlsHref(fullHref, extras, "thermal") ?? undefined} download>
          {t("Thermal full")}
        </a>
      ) : null}
    </>
  );
}
