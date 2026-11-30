"use client";

import { CATALOGS, LIMITATIONS, type Catalog, type CatalogRole } from "@/lib/catalog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const GROUPS: { role: CatalogRole; title: string }[] = [
  { role: "search", title: "Searched" },
  { role: "account", title: "Official portals, not searched" },
  { role: "quote", title: "Quote only, not searched" },
];

export function SourcesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(720px,calc(100dvh-2rem))] overflow-y-auto">
        <DialogTitle>About Nadir</DialogTitle>
        <DialogDescription>
          Nadir searches the catalogs below and no others. The satellite background is a reference map, not a scene from these catalogs.
        </DialogDescription>
        {GROUPS.map((group) => (
          <section key={group.role} className="mt-4">
            <h3 className="text-sm font-medium">{group.title}</h3>
            <ul className="mt-2 grid gap-3">
              {CATALOGS.filter((catalog) => catalog.role === group.role).map((catalog) => (
                <li key={catalog.id} className="rounded-2xl bg-black/[0.04] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: catalog.color }} />
                    <p className="text-sm font-medium">{catalog.label}</p>
                    <span className="ml-auto text-xs text-muted">{statusLabel(catalog)}</span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted">{catalog.short}</p>
                  <p className="mt-1 text-xs leading-5"><span className="text-muted">Coverage. </span>{catalog.coverage}</p>
                  <p className="text-xs leading-5"><span className="text-muted">Resolution. </span>{catalog.resolution}</p>
                  <p className="text-xs leading-5"><span className="text-muted">Preview. </span>{catalog.preview}</p>
                  <p className="text-xs leading-5"><span className="text-muted">Download. </span>{catalog.download}</p>
                  <p className="text-xs leading-5"><span className="text-muted">License. </span>{catalog.licenseSummary}</p>
                  <p className="text-xs leading-5"><span className="text-muted">Limit. </span>{catalog.limitations}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="mt-4">
          <p className="text-sm font-medium">What this does not cover</p>
          <ul className="mt-2 grid list-disc gap-1 pl-4 text-xs leading-5 text-muted">
            {LIMITATIONS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="mt-4 border-t border-black/10 pt-4">
          <p className="text-sm">Developed by Jose Luis Landivar Scott, Texas A&M AgriLife Research</p>
          <p className="mt-2 text-xs leading-5 text-muted">
            How to cite: Landivar Scott, Jose Luis. Nadir. Texas A&M AgriLife Research, 2026.
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">Released under the MIT License.</p>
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
