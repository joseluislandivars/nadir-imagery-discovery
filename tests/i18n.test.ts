import { describe, expect, it } from "vitest";
import { formatAcquired, formatAreaKm2 } from "@/lib/format";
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
    expect(formatAcquired("2026-11-30T00:00:00Z", false, "es")).toBe("30 nov 2026");
    expect(formatAcquired("2026-01-15T00:00:00Z", false, "es")).toContain("ene");
    expect(formatAcquired("2026-11-30T00:00:00Z", false, "en")).toContain("2026");
    expect(formatAreaKm2(12086.38, "es")).toBe("12.086,38 km²");
    expect(formatAreaKm2(12.5)).toBe("12.50 km²");
    expect(translate("es", "3,660 × 3,660")).toBe("3.660 × 3.660");
    expect(translate("es", "All")).toBe("Todo");
    expect(translate("es", "Paid")).toBe("De pago");
    expect(translate("es", "Coastal")).toBe("Aerosol costero");
    expect(translate("es", "Cirrus")).toBe("Cirros");
    expect(translate("es", "Near-infrared")).toBe("Infrarrojo cercano");
    expect(translate("es", "Shortwave infrared 1")).toBe("Infrarrojo de onda corta 1");
    expect(translate("es", "Cloud cover up to {n}%")).toBe("Nubosidad máxima: {n}%");
    expect(translate("es", "Grid")).toBe("Cuadrícula");
    expect(translate("es", "Copernicus Sentinel Data Legal Notice")).toBe("Aviso legal de datos Copernicus Sentinel");
    expect(translate("es", "Download")).toBe("Descargar escena completa");
    expect(translate("en", "Download")).toBe("Download");
    expect(translate("es", "UTM zone 14N")).toBe("UTM zona 14N");
    expect(translate("es", "NAD83 / UTM zone 14N")).toBe("NAD83 / UTM zona 14N");
    expect(translate("es", "WGS 84 / UTM zone 14N (EPSG:32614)")).toBe("WGS 84 / UTM zona 14N (EPSG:32614)");
    expect(translate("es", "Coastal aerosol, Blue, B05, Cirrus, Shortwave infrared 1")).toBe("Aerosol costero, Azul, B05, Cirros, Infrarrojo de onda corta 1");
    expect(translate("es", "Event list generated Nov 30, 2026. These are disaster activations, not single scenes.")).toContain("30 nov 2026");
    const { path } = writeShare({ lat: 30.63, lng: -96.34, zoom: 11, geometry: null });
    expect(path).not.toMatch(/lang|locale/);
  });
});
