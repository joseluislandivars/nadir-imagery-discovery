import { describe, expect, it } from "vitest";
import { formatAcquired, formatAreaKm2 } from "@/lib/format";
import { LIMITATIONS } from "@/lib/catalog";
import { ES, PT, translate } from "@/lib/i18n";
import { readShare, writeShare } from "@/lib/share";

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
    expect(translate("es", "Preparing file…")).toBe("Preparando archivo…");
    expect(translate("en", "Preparing file…")).toBe("Preparing file…");
    expect(translate("es", "Global land. Each scene is one Sentinel-2 tile, from Landsat or Sentinel-2.")).toBe(
      "Cada escena es una tesela de 30 m armonizada de Landsat y Sentinel-2.",
    );
    expect(translate("en", "Download")).toBe("Download");
    expect(translate("es", "UTM zone 14N")).toBe("UTM zona 14N");
    expect(translate("es", "NAD83 / UTM zone 14N")).toBe("NAD83 / UTM zona 14N");
    expect(translate("es", "WGS 84 / UTM zone 14N (EPSG:32614)")).toBe("WGS 84 / UTM zona 14N (EPSG:32614)");
    expect(translate("es", "Coastal aerosol, Blue, B05, Cirrus, Shortwave infrared 1")).toBe("Aerosol costero, Azul, B05, Cirros, Infrarrojo de onda corta 1");
    expect(translate("es", "Event list generated Nov 30, 2026. These are disaster activations, not single scenes.")).toContain("30 nov 2026");
    const { path } = writeShare({ lat: 30.63, lng: -96.34, zoom: 11, geometry: null });
    expect(path).not.toMatch(/lang|locale/);
  });

  it("has every key in English, Spanish, and Portuguese", () => {
    const spanish = Object.keys(ES).sort();
    const portuguese = Object.keys(PT).sort();
    expect(portuguese).toEqual(spanish);
    for (const key of spanish) {
      expect(translate("en", key)).toBe(key);
      expect(ES[key]?.length).toBeGreaterThan(0);
      expect(PT[key]?.length).toBeGreaterThan(0);
    }
    expect(translate("en", "6 of 23 scenes match the cloud filter")).toBe("6 of 23 scenes match the cloud filter");
    expect(translate("es", "6 of 23 scenes match the cloud filter")).toBe("6 de 23 escenas cumplen el filtro de nubes");
    expect(translate("pt", "6 of 23 scenes match the cloud filter")).toBe("6 de 23 cenas atendem ao filtro de nuvens");
    expect(translate("es", "Show 12 more")).toBe("Mostrar 12 más");
    expect(translate("pt", "Show 12 more")).toBe("Mostrar mais 12");
    expect(translate("pt", "Preparing file…")).toBe("Preparando arquivo…");
    expect(translate("pt", "Download NDVI")).toBe("Baixar NDVI");
    expect(translate("es", "Download weather")).toBe("Descargar clima");
    expect(translate("pt", "Download weather")).toBe("Baixar clima");
    expect(translate("en", "Download weather")).toBe("Download weather");
    expect(translate("es", "Cloud over your area")).toBe("Nubes en tu área");
    expect(translate("es", "Cloud (whole tile)")).toBe("Nubes (tesela completa)");
    expect(translate("pt", "Cloud over your area")).toBe("Nuvens na sua área");
    expect(translate("pt", "Cloud (whole tile)")).toBe("Nuvens (bloco inteiro)");
    expect(translate("en", "Cloud over your area")).toBe("Cloud over your area");
    expect(translate("en", "Cloud (whole tile)")).toBe("Cloud (whole tile)");
    expect(translate("pt", "Download selected ({n})")).toBe("Baixar selecionadas ({n})");
    expect(translate("es", "Newest")).toBe("Más reciente");
    expect(translate("es", "Oldest")).toBe("Más antigua");
    expect(translate("es", "Finest resolution")).toBe("Mayor resolución");
    expect(translate("es", "Least cloudy")).toBe("Menos nubes");
    expect(translate("pt", "Newest")).toBe("Mais recente");
    expect(translate("pt", "Oldest")).toBe("Mais antiga");
    expect(translate("pt", "Finest resolution")).toBe("Maior resolução");
    expect(translate("pt", "Least cloudy")).toBe("Menos nuvens");
    expect(translate("pt", "Developed by Jose Luis Landivar Scott")).toBe("Desenvolvido por Jose Luis Landivar Scott");
    expect(translate("pt", "How to cite: Landivar Scott, Jose Luis. Nadir. 2026.")).toBe("Como citar: Landivar Scott, Jose Luis. Nadir. 2026.");
    expect(translate("es", "Nadir is a personal project and is not affiliated with or endorsed by Texas A&M AgriLife Research.")).toBe(
      "Nadir es un proyecto personal y no está afiliado ni respaldado por Texas A&M AgriLife Research.",
    );
    expect(formatAcquired("2026-11-30T00:00:00Z", false, "pt")).toBe("30 nov 2026");
    expect(formatAcquired("2026-02-15T00:00:00Z", false, "pt")).toContain("fev");
    expect(formatAreaKm2(12086.38, "pt")).toBe("12.086,38 km²");
    const oldest = writeShare({ lat: 30.63, lng: -96.34, zoom: 11, geometry: null, sort: "oldest" });
    expect(readShare(oldest.path)?.sort).toBe("oldest");
    expect(writeShare({ lat: 30.63, lng: -96.34, zoom: 11, geometry: null, sort: "newest" }).path).not.toContain("sort=");
  });
});
