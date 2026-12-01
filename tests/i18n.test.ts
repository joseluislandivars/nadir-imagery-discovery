import { describe, expect, it } from "vitest";
import { formatAcquired } from "@/lib/format";
import { LIMITATIONS } from "@/lib/catalog";
import { translate } from "@/lib/i18n";
import { writeShare } from "@/lib/share";

describe("language", () => {
  it("translates catalog copy and keeps product names", () => {
    const line = LIMITATIONS[2] ?? "";
    const spanish = translate("es", line);
    expect(spanish).not.toBe(line);
    expect(spanish).toContain("HLS");
    expect(spanish).toContain("Landsat");
    expect(translate("es", "Free to use. Cite LP DAAC and the HLS project.")).toContain("LP DAAC");
    expect(translate("en", "Search this area")).toBe("Search this area");
  });

  it("formats January in es-MX and leaves share links without a language", () => {
    expect(formatAcquired("2026-01-15T00:00:00Z", false, "es").toLowerCase()).toContain("ene");
    const { path } = writeShare({ lat: 30.63, lng: -96.34, zoom: 11, geometry: null });
    expect(path).not.toMatch(/lang|locale/);
  });
});
