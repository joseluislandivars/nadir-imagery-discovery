import { fromArrayBuffer } from "geotiff";
import { describe, expect, it } from "vitest";
import { writeGeoTiff } from "@/lib/geotiff-write";
import { stackRtcImages } from "@/lib/sentinel1-stack";

describe("Sentinel-1 RTC stack", () => {
  it("writes VV and VH together with linear gamma0 units", async () => {
    const vv = await imageOf([0.11, -32768, 0.2, 0.05, 0.08, 0.09]);
    const vh = await imageOf([0.03, -32768, 0.04, 0.01, 0.02, 0.015]);
    const stacked = await stackRtcImages(vv, vh);
    const bytes = await readStream(stacked.stream);
    expect(bytes.byteLength).toBe(stacked.totalBytes);
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    const image = await (await fromArrayBuffer(copy)).getImage();
    expect(image.getSamplesPerPixel()).toBe(2);
    expect(image.getWidth()).toBe(3);
    expect(image.getHeight()).toBe(2);
    expect(Number.isNaN(image.getGDALNoData())).toBe(true);
    expect(image.fileDirectory.getValue(259)).toBe(8);
    expect(await image.fileDirectory.loadValue("Predictor")).toBe(3);
    const metadata = String(await image.fileDirectory.loadValue("GDAL_METADATA"));
    expect(metadata).toContain("linear gamma0");
    expect(metadata.match(/linear gamma0/g)).toHaveLength(2);
    const raster = await image.readRasters({ interleave: true });
    expect(Number(raster[0])).toBeCloseTo(0.11);
    expect(Number(raster[1])).toBeCloseTo(0.03);
    expect(Number.isNaN(Number(raster[2]))).toBe(true);
    expect(Number.isNaN(Number(raster[3]))).toBe(true);
  });
});

async function imageOf(values: number[]) {
  const buffer = writeGeoTiff({
    samples: new Float32Array(values),
    width: 3,
    height: 2,
    channels: 1,
    kind: "float32",
    originX: 480420,
    originY: 3244330,
    pixelX: 10,
    pixelY: 10,
    epsg: 32614,
    nodata: -32768,
    overviews: false,
  });
  return (await fromArrayBuffer(buffer)).getImage();
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    size += step.value.byteLength;
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
