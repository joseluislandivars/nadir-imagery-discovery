import { describe, expect, it } from "vitest";
import { nldasLand } from "@/lib/nldas-land";
import {
  addCalendarDays,
  aggregateDay,
  dayOfYear,
  formatWea,
  hoursInRange,
  compareDays,
  lastCompletePrefix,
  nextEarthdataUrl,
  nldasCell,
  parseNldasAscii,
  relativeHumidity,
  sampleFromReading,
  utcHoursOnChicagoDate,
  weatherFilename,
  weatherPoint,
  weatherSpan,
  type HourSample,
} from "@/lib/wea";

const hourA: HourSample = { tairK: 273.15, qair: 0.003, psurfPa: 100_000, windEast: 1, windNorth: 0, rainMm: 2.54, swDown: 100 };
const hourB: HourSample = { tairK: 283.15, qair: 0.005, psurfPa: 101_000, windEast: 0, windNorth: 2, rainMm: 0, swDown: 200 };

describe("wea file", () => {
  it("writes the header and daily columns at the fixed widths", () => {
    const totals = aggregateDay([hourA, hourB]);
    expect(totals).not.toBeNull();
    const text = formatWea(2026, [
      { doy: 1, month: 1, day: 1, ...totals! },
      { doy: 297, month: 10, day: 24, solar: 308.5, tmax: 74.53, tmin: 51.31, rain: 0, wind: 144.56, rhMean: 75.27, rhMax: 93.4, rhMin: 51.5 },
    ]);
    const lines = text.split("\n");
    expect(lines[0]).toBe("         2026       0       0       0       0\r");
    expect(lines[0]).toHaveLength(46);
    expect(lines[1]).toBe("    1  '01/01'   25.81   50.00   32.00    0.10    6.71   72.36   78.77   65.96    0.00    0.00    0.00\r");
    expect(lines[2]).toBe("  297  '10/24'  308.50   74.53   51.31    0.00  144.56   75.27   93.40   51.50    0.00    0.00    0.00\r");
    expect(lines[3]).toBe("");
    for (const line of [lines[1], lines[2]]) {
      expect(line?.slice(0, 5)).toHaveLength(5);
      expect(line?.slice(5, 14)).toHaveLength(9);
      expect(line?.slice(5, 14)).toMatch(/'\d{2}\/\d{2}'/);
      for (let column = 0; column < 11; column += 1) {
        expect(line?.slice(14 + column * 8, 22 + column * 8)).toHaveLength(8);
      }
    }
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.endsWith("\r\n\r\n")).toBe(false);
    expect([...text].every((char) => char.charCodeAt(0) < 128)).toBe(true);
    expect(text.includes("\n") && text.replaceAll("\r\n", "").includes("\n")).toBe(false);
  });

  it("converts radiation, temperature, rain, wind, and humidity", () => {
    expect(relativeHumidity(0.007, 101_325, 293.15).toFixed(2)).toBe("48.59");
    const totals = aggregateDay([hourA, hourB]);
    expect(totals?.solar.toFixed(2)).toBe("25.81");
    expect(totals?.tmax.toFixed(2)).toBe("50.00");
    expect(totals?.tmin.toFixed(2)).toBe("32.00");
    expect(totals?.rain.toFixed(2)).toBe("0.10");
    expect(totals?.wind.toFixed(2)).toBe("6.71");
    expect(aggregateDay([{ ...hourA, tairK: -9999 }])).toBeNull();
  });

  it("snaps the centroid to the NLDAS cell and refuses points outside the grid", () => {
    expect(nldasCell(30.63, -96.34)).toEqual({ i: 229, j: 45, lat: 30.6875, lon: -96.3125 });
    expect(nldasCell(25.0625, -124.9375)).toMatchObject({ i: 0, j: 0 });
    expect(nldasCell(52.9375, -67.0625)).toMatchObject({ i: 463, j: 223 });
    expect(nldasCell(21, -96)).toBeNull();
    expect(nldasCell(64.2, -149.5)).toBeNull();
    expect(nldasCell(30, -66)).toBeNull();
    expect(weatherFilename(30.6875, -96.3125, 2026)).toBe("nadir_weather_30.6875_-96.3125_2026.wea");
  });

  it("reads one OPeNDAP ASCII cell", () => {
    const text = [
      "Tair.Tair[1][1][1]",
      "[0][45][229] 273.15",
      "Qair.Qair[1][1][1]",
      "[0][45][229] 0.003",
      "PSurf.PSurf[1][1][1]",
      "[0][45][229] 100000",
      "Wind_E.Wind_E[1][1][1]",
      "[0][45][229] 1",
      "Wind_N.Wind_N[1][1][1]",
      "[0][45][229] 0",
      "Rainf.Rainf[1][1][1]",
      "[0][45][229] 2.54",
      "SWdown.SWdown[1][1][1]",
      "[0][45][229] 100",
    ].join("\n");
    const reading = parseNldasAscii(text);
    expect(sampleFromReading(reading!)).toMatchObject({ tairK: 273.15, rainMm: 2.54, swDown: 100 });
    expect(parseNldasAscii("Error { the index is out of range }")).toBeNull();
  });

  it("keeps Chicago local days, including the daylight-saving lengths", () => {
    expect(utcHoursOnChicagoDate(2026, 1, 15)).toHaveLength(24);
    expect(utcHoursOnChicagoDate(2026, 3, 8)).toHaveLength(23);
    expect(utcHoursOnChicagoDate(2026, 11, 1)).toHaveLength(25);
    expect(dayOfYear({ year: 2026, month: 10, day: 24 })).toBe(297);
    expect(hoursInRange({ year: 2026, month: 1, day: 1 }, { year: 2026, month: 1, day: 2 })).toBe(48);
    expect(weatherSpan(Date.parse("2026-12-01T20:00:00Z"))).toEqual({
      start: { year: 2026, month: 1, day: 1 },
      end: { year: 2026, month: 11, day: 30 },
    });
    expect(weatherSpan(Date.parse("2026-01-01T06:30:00Z"))).toBeNull();
    expect(nldasLand(27.67134, -97.38903)).toBe(true);
    expect(nldasLand(30.63, -96.34)).toBe(true);
    expect(nldasLand(-23.55, -46.63)).toBe(false);
    expect(nldasLand(25.5, -90)).toBe(false);
    expect(nldasLand(44, -87)).toBe(false);
    expect(nldasLand(37.76919, -122.48234)).toBe(true);
    expect(nextEarthdataUrl("https://opendap.earthdata.nasa.gov/collections/x", "/login/urs")).toBe("https://opendap.earthdata.nasa.gov/login/urs");
    expect(nextEarthdataUrl("https://opendap.earthdata.nasa.gov/login/urs", "https://urs.earthdata.nasa.gov/oauth/authorize?client_id=abc")).toContain("urs.earthdata.nasa.gov");
    expect(nextEarthdataUrl("https://opendap.earthdata.nasa.gov/login/urs", "https://evil.example/steal")).toBeNull();
    expect(nextEarthdataUrl("https://opendap.earthdata.nasa.gov/login/urs", "http://urs.earthdata.nasa.gov/oauth/authorize")).toBeNull();
    const january = { year: 2026, month: 1, day: 1 };
    const through = awaitLast({
      start: january,
      end: addCalendarDays(january, 4),
      completeThrough: addCalendarDays(january, 2),
    });
    return expect(through).resolves.toEqual({ year: 2026, month: 1, day: 3 });
  });

  it("reads longitude from lon or lng and rejects a missing one", () => {
    expect(weatherPoint(new URLSearchParams("lat=37.76935&lon=-122.47447"))).toEqual({ lat: 37.76935, lon: -122.47447 });
    expect(weatherPoint(new URLSearchParams("lat=37.76935&lng=-122.47447"))).toEqual({ lat: 37.76935, lon: -122.47447 });
    expect(weatherPoint(new URLSearchParams("lat=37.76935"))).toBeNull();
  });
});

function awaitLast({
  start,
  end,
  completeThrough,
}: {
  start: { year: number; month: number; day: number };
  end: { year: number; month: number; day: number };
  completeThrough: { year: number; month: number; day: number };
}) {
  return lastCompletePrefix(start, end, async (from, to) => {
    if (compareDays(to, completeThrough) <= 0) return hoursInRange(from, to);
    return hoursInRange(from, to) - 3;
  });
}
