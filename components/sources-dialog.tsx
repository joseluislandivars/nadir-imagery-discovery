"use client";

import { CATALOGS, LIMITATIONS } from "@/lib/catalog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function SourcesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(720px,calc(100dvh-2rem))] overflow-y-auto">
        <DialogTitle>Catalogs Nadir searches</DialogTitle>
        <DialogDescription>
          The satellite background is a reference map. It is not a scene from these catalogs.
        </DialogDescription>
        <ul className="mt-4 grid gap-3">
          {CATALOGS.map((catalog) => (
            <li key={catalog.id} className="rounded-2xl bg-black/[0.04] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: catalog.color }} />
                <p className="text-sm font-medium">{catalog.label}</p>
                <span className="ml-auto text-xs text-muted">{catalog.searchable ? (catalog.cost === "free" ? "Searched · free" : "Searched") : "Not searched · paid"}</span>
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
        <div className="mt-4">
          <p className="text-sm font-medium">What this does not cover</p>
          <ul className="mt-2 grid list-disc gap-1 pl-4 text-xs leading-5 text-muted">
            {LIMITATIONS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
