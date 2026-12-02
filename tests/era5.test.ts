import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  aggregateEra5Day,
  era5Cell,
  era5Months,
  era5Span,
  era5Wea,
  relativeHumidityFromDewpoint,
  cdsJobLocation,
  WEATHER_DOWNLOADS,
  showWeatherButton,
  type Era5Hour,
} from "@/lib/era5";
import { readEra5Netcdf } from "@/lib/era5-nc";

const hours: Era5Hour[] = [
  { t2mK: 293.15, d2mK: 283.15, u10: 3, v10: 4, ssrd: 41840, tpM: 0.0254 },
  { t2mK: 273.15, d2mK: 270.15, u10: 0, v10: 0, ssrd: 20920, tpM: 0 },
];

describe("ERA5 weather", () => {
  it("converts radiation, temperature, rain, wind, and dewpoint humidity", () => {
    expect(relativeHumidityFromDewpoint(293.15, 293.15)).toBe(100);
    expect(relativeHumidityFromDewpoint(293.15, 283.15)).toBeCloseTo(52.52, 1);
    const day = aggregateEra5Day(hours);
    expect(day?.solar).toBeCloseTo(1.5, 6);
    expect(day?.tmax).toBeCloseTo(68, 6);
    expect(day?.tmin).toBeCloseTo(32, 6);
    expect(day?.rain).toBeCloseTo(1, 6);
    expect(day?.wind).toBeCloseTo(11.184678, 6);
    const text = era5Wea(2026, [{ day: { year: 2026, month: 1, day: 1 }, samples: hours }]);
    const row = text?.split("\r\n")[1] ?? "";
    expect(row.startsWith("    1  '01/01'    1.50   68.00   32.00    1.00   11.18")).toBe(true);
    expect(row.endsWith("    0.00    0.00    0.00")).toBe(true);
    expect(text?.endsWith("\r\n")).toBe(true);
    expect(text?.includes("\n\n")).toBe(false);
  });

  it("uses NLDAS on land and ERA5 only where that grid has no land", () => {
    expect(WEATHER_DOWNLOADS).toBe(false);
    expect(showWeatherButton(27.67134, -97.38903, false)).toBe(true);
    expect(showWeatherButton(-23.55, -46.63, false)).toBe(false);
    expect(showWeatherButton(-23.55, -46.63, true)).toBe(true);
    expect(showWeatherButton(25.5, -90, false)).toBe(false);
    expect(showWeatherButton(25.5, -90, true)).toBe(true);
    expect(showWeatherButton(37.76935, -122.47447, { nldas: false, era5: true })).toBe(false);
    expect(showWeatherButton(37.76935, -122.47447, { nldas: true, era5: false })).toBe(true);
    expect(showWeatherButton(-23.55, -46.63, { nldas: true, era5: false })).toBe(false);
    expect(era5Cell(-23.55, -46.63)).toEqual({ lat: -23.5, lon: -46.75 });
  });

  it("reads a CDS job from the monitor link when the body has no jobID", () => {
    const href = "https://cds.climate.copernicus.eu/api/retrieve/v1/jobs/abc";
    expect(cdsJobLocation({ status: "accepted", links: [{ rel: "monitor", href }] }, null)).toBe(href);
    expect(cdsJobLocation({ jobID: "abc" }, null)).toBe(href);
    expect(cdsJobLocation({}, "https://example.test/jobs/abc")).toBeNull();
  });

  it("stops five days back and never asks for a day a month does not have", () => {
    expect(era5Span(Date.parse("2026-12-01T18:00:00Z"))).toEqual({
      start: { year: 2026, month: 1, day: 1 },
      end: { year: 2026, month: 11, day: 26 },
    });
    expect(era5Span(Date.parse("2026-01-03T18:00:00Z"))).toBeNull();
    const months = era5Months({ year: 2024, month: 1, day: 30 }, { year: 2024, month: 3, day: 1 });
    expect(months.map((month) => [month.month, month.days.at(-1)])).toEqual([
      ["01", "31"],
      ["02", "29"],
      ["03", "01"],
    ]);
  });

  it("reads one grid point out of an ERA5 file", async () => {
    const bytes = new Uint8Array(await readFile(path.join(process.cwd(), "tests/fixtures/era5-two-hours.nc")));
    const parsed = await readEra5Netcdf(bytes);
    const first = parsed?.get(Date.parse("2026-01-01T06:00:00Z"));
    expect(first?.t2mK).toBeCloseTo(293.15, 2);
    expect(first?.ssrd).toBeCloseTo(41840, 1);
    expect(first?.tpM).toBeCloseTo(0.0254, 4);
    expect(parsed?.get(Date.parse("2026-01-01T07:00:00Z"))?.t2mK).toBeCloseTo(273.15, 1);
  });
});
