"use client";

import { useState } from "react";
import { useT } from "@/components/locale";
import { reflectanceHref } from "@/lib/downloads";

export function ReflectanceLinks({ areaHref, dense = false }: { areaHref: string; dense?: boolean }) {
  const t = useT();
  const [edges, setEdges] = useState(false);
  const [scl, setScl] = useState(false);
  const link = dense
    ? "inline-flex h-7 items-center bg-transparent p-0 text-[11px] font-medium leading-none text-blue"
    : "inline-flex h-11 items-center bg-transparent p-0 text-sm font-medium leading-none text-blue";
  return (
    <>
      <a className={link} href={areaHref} download>
        {t("Visual (RGB, 8-bit)")}
      </a>
      <a className={link} href={reflectanceHref(areaHref, edges, scl)} download>
        {t("Reflectance (L2A)")}
      </a>
      <button type="button" aria-pressed={edges} className={link} onClick={() => setEdges((value) => !value)}>
        {t("Red edge and SWIR")}
      </button>
      <button type="button" aria-pressed={scl} className={link} onClick={() => setScl((value) => !value)}>
        {t("SCL")}
      </button>
    </>
  );
}
