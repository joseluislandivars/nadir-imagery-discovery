"use client";

import { useT } from "@/components/locale";
import { CATALOGS, LIMITATIONS, type Catalog, type CatalogRole } from "@/lib/catalog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const GROUPS: { role: CatalogRole; title: string }[] = [
  { role: "search", title: "Searched" },
  { role: "account", title: "Official portals, not searched" },
  { role: "quote", title: "Quote only, not searched" },
];

export function SourcesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(720px,calc(100dvh-2rem))] overflow-y-auto">
        <DialogTitle>{t("About Nadir")}</DialogTitle>
        <DialogDescription>
          {t("Nadir searches the catalogs below and no others. The satellite background is a reference map, not a scene from these catalogs.")}
        </DialogDescription>
        {GROUPS.map((group) => (
          <section key={group.role} className="mt-4">
            <h3 className="text-sm font-medium">{t(group.title)}</h3>
            <ul className="mt-2 grid gap-3">
              {CATALOGS.filter((catalog) => catalog.role === group.role).map((catalog) => (
                <li key={catalog.id} className="rounded-2xl bg-black/[0.04] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: catalog.color }} />
                    <p className="text-sm font-medium">{catalog.label}</p>
                    <span className="ml-auto text-xs text-muted">{t(statusLabel(catalog))}</span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted">{t(catalog.short)}</p>
                  <p className="mt-1 text-xs leading-5"><span className="text-muted">{t("Coverage. ")}</span>{t(catalog.coverage)}</p>
                  <p className="text-xs leading-5"><span className="text-muted">{t("Resolution. ")}</span>{t(catalog.resolution)}</p>
                  <p className="text-xs leading-5"><span className="text-muted">{t("Preview. ")}</span>{t(catalog.preview)}</p>
                  <p className="text-xs leading-5"><span className="text-muted">{t("Download. ")}</span>{t(catalog.download)}</p>
                  <p className="text-xs leading-5"><span className="text-muted">{t("License. ")}</span>{t(catalog.licenseSummary)}</p>
                  <p className="text-xs leading-5"><span className="text-muted">{t("Limit. ")}</span>{t(catalog.limitations)}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="mt-4">
          <p className="text-sm font-medium">{t("What this does not cover")}</p>
          <ul className="mt-2 grid list-disc gap-1 pl-4 text-xs leading-5 text-muted">
            {LIMITATIONS.map((item) => (
              <li key={item}>{t(item)}</li>
            ))}
          </ul>
        </div>
        <div className="mt-4 border-t border-black/10 pt-4">
          <p className="text-sm">{t("Developed by Jose Luis Landivar Scott")}</p>
          <p className="mt-2 text-xs leading-5 text-muted">
            {t("Nadir is a personal project and is not affiliated with or endorsed by Texas A&M AgriLife Research.")}
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            {t("How to cite: Landivar Scott, Jose Luis. Nadir. 2026.")}
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">{t("Released under the MIT License.")}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function statusLabel(catalog: Catalog): string {
  if (catalog.role === "search") return "Searched · free";
  if (catalog.role === "account") return "Link only · free account";
  return "Link only · quote";
}
