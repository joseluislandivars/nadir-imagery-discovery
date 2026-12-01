import h5wasm from "h5wasm/node";
import type { Dataset } from "h5wasm/node";
import type { Era5Hour } from "@/lib/era5";

const VARIABLES = ["t2m", "d2m", "u10", "v10", "ssrd", "tp"] as const;

/** Hours from an ERA5 single-level NetCDF, keyed by validity time in milliseconds. */
export async function readEra5Netcdf(bytes: Uint8Array): Promise<Map<number, Era5Hour> | null> {
  const { FS } = await h5wasm.ready;
  const name = `era5-${crypto.randomUUID()}.nc`;
  FS.writeFile(name, bytes);
  const file = new h5wasm.File(name, "r");
  try {
    const time = dataset(file, "valid_time") ?? dataset(file, "time");
    if (!time) return null;
    const units = attributeText(time, "units");
    const stamps = numbers(time.value).map((value) => timeMs(value, units));
    if (stamps.length === 0 || stamps.some((stamp) => stamp == null)) return null;
    const series = new Map<string, number[]>();
    for (const variable of VARIABLES) {
      const values = dataset(file, variable);
      if (!values) return null;
      const flat = numbers(values.value);
      const fill = numbers(values.attrs._FillValue?.value)[0];
      const spatial = flat.length / stamps.length;
      if (!Number.isInteger(spatial) || spatial < 1) return null;
      const column: number[] = [];
      for (let index = 0; index < stamps.length; index += 1) {
        const value = flat[index * spatial];
        column.push(value == null || (fill != null && Math.abs(value - fill) < 1e-3) ? Number.NaN : value);
      }
      series.set(variable, column);
    }
    const hours = new Map<number, Era5Hour>();
    stamps.forEach((stamp, index) => {
      if (stamp == null) return;
      hours.set(stamp, {
        t2mK: series.get("t2m")?.[index] ?? Number.NaN,
        d2mK: series.get("d2m")?.[index] ?? Number.NaN,
        u10: series.get("u10")?.[index] ?? Number.NaN,
        v10: series.get("v10")?.[index] ?? Number.NaN,
        ssrd: series.get("ssrd")?.[index] ?? Number.NaN,
        tpM: series.get("tp")?.[index] ?? Number.NaN,
      });
    });
    return hours;
  } finally {
    file.close();
    try {
      FS.unlink(name);
    } catch {
      // The in-memory file is already gone.
    }
  }
}

function dataset(file: InstanceType<typeof h5wasm.File>, name: string): Dataset | null {
  const entity = file.get(name);
  if (!entity || !("type" in entity) || entity.type !== "Dataset" || !("value" in entity)) return null;
  return entity;
}

function attributeText(entity: Dataset, name: string): string {
  const value = entity.attrs[name]?.value;
  return typeof value === "string" ? value : "";
}

function numbers(value: unknown, into: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) {
    into.push(value);
    return into;
  }
  if (typeof value === "bigint") {
    into.push(Number(value));
    return into;
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    const view = value as unknown as ArrayLike<number | bigint>;
    for (let index = 0; index < view.length; index += 1) numbers(view[index], into);
    return into;
  }
  if (Array.isArray(value)) {
    for (const item of value) numbers(item, into);
  }
  return into;
}

function timeMs(value: number, units: string): number | null {
  const match = /^(\w+)\s+since\s+(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?))?/i.exec(units.trim());
  if (!match?.[1] || !match[2]) return null;
  const origin = Date.parse(`${match[2]}T${match[3] ?? "00:00:00"}Z`);
  const unit = match[1].toLowerCase();
  const scale = unit.startsWith("sec") ? 1000 : unit.startsWith("min") ? 60_000 : unit.startsWith("hour") ? 3_600_000 : unit.startsWith("day") ? 86_400_000 : null;
  if (!scale || !Number.isFinite(origin)) return null;
  return origin + value * scale;
}
