import JSZip from "jszip";
import { needsPreparedDownload, savePreparedDownload } from "@/lib/prepare-download";

const ZIP_LIMIT = 64 * 1024 * 1024;

/** One zip when every file is small enough to hold. Otherwise each file downloads on its own. */
export async function downloadScenes(hrefs: string[]): Promise<void> {
  const list = [...new Set(hrefs.filter((href) => href.length > 0))];
  if (list.length === 0) return;
  if (list.length === 1 || list.some((href) => needsPreparedDownload(href))) {
    for (const href of list) await savePreparedDownload(href);
    return;
  }
  const sizes = await Promise.all(list.map(contentLength));
  const total = sizes.reduce<number>((sum, size) => sum + (size ?? Number.POSITIVE_INFINITY), 0);
  if (sizes.some((size) => size == null || size > ZIP_LIMIT) || total > ZIP_LIMIT) {
    for (const href of list) await savePreparedDownload(href);
    return;
  }
  const files: { name: string; bytes: ArrayBuffer }[] = [];
  for (const href of list) {
    const response = await fetch(href, { cache: "no-store" });
    if (!response.ok) throw new Error(await downloadError(response));
    files.push({ name: fileName(response, files.length), bytes: await response.arrayBuffer() });
  }
  if (files.length === 0) throw new Error("That download is not available.");
  if (files.length === 1 && files[0]) {
    saveBlob(new Blob([files[0].bytes]), files[0].name);
    return;
  }
  const zip = new JSZip();
  const used = new Set<string>();
  for (const file of files) zip.file(uniqueName(file.name, used), file.bytes);
  saveBlob(await zip.generateAsync({ type: "blob" }), "nadir-scenes.zip");
}

const KNOWN_DOWNLOAD_ERRORS = new Set([
  "That download is not available.",
  "That download is not valid.",
  "The provider did not return the file.",
  "Too many download links. Wait a moment and try again.",
]);

async function contentLength(href: string): Promise<number> {
  let response: Response;
  try {
    response = await fetch(href, { method: "HEAD", cache: "no-store" });
  } catch {
    throw new Error("That download is not available.");
  }
  if (!response.ok) throw new Error(await downloadError(response));
  const length = responseLength(response.headers);
  if (length == null) throw new Error("That download is not available.");
  return length;
}

function responseLength(headers: Headers): number | null {
  const raw = headers.get("content-length") ?? headers.get("x-nadir-bytes");
  const length = Number(raw);
  return Number.isFinite(length) && length >= 0 ? length : null;
}

async function downloadError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && KNOWN_DOWNLOAD_ERRORS.has(body.error)) return body.error;
  } catch {
    // A HEAD response often has no body.
  }
  return "That download is not available.";
}

function fileName(response: Response, index: number): string {
  const match = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
  return (match?.[1] || `scene-${index + 1}.tif`).replace(/[\\/]/g, "_");
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let next = 2;
  while (used.has(`${stem}-${next}${ext}`)) next += 1;
  const unique = `${stem}-${next}${ext}`;
  used.add(unique);
  return unique;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
