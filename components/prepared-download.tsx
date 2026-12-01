"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/components/locale";
import { needsPreparedDownload, savePreparedDownload } from "@/lib/prepare-download";

export function PreparedDownload({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const t = useT();
  const [preparing, setPreparing] = useState(false);
  return (
    <a
      href={href}
      download
      className={className}
      aria-busy={preparing || undefined}
      onClick={(event) => {
        if (preparing) {
          event.preventDefault();
          return;
        }
        if (!needsPreparedDownload(href)) return;
        event.preventDefault();
        setPreparing(true);
        void savePreparedDownload(href).finally(() => setPreparing(false));
      }}
    >
      {preparing ? <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-black/15 border-t-black/70" aria-hidden="true" /> : null}
      {preparing ? t("Preparing file…") : children}
    </a>
  );
}
