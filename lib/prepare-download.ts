const KNOWN_DOWNLOAD_ERRORS = new Set([
  "That download is not available.",
  "That download is not valid.",
  "The provider did not return the file.",
  "Too many download links. Wait a moment and try again.",
]);

/** Sentinel-1 full scenes are not offered. A leftover link should fail instead of saving a status body. */
export function needsPreparedDownload(href: string): boolean {
  return href.includes("source=sentinel-1") && !href.includes("clip=1");
}

export async function savePreparedDownload(href: string): Promise<void> {
  if (!needsPreparedDownload(href)) {
    clickDownload(href);
    return;
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await fetch(href, { method: "HEAD", cache: "no-store" });
    } catch {
      response = null;
    }
    if (response?.status === 200) {
      clickDownload(href);
      return;
    }
    if (response && response.status !== 202) throw new Error(await downloadError(response));
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("That download is not available.");
}

function clickDownload(href: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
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
