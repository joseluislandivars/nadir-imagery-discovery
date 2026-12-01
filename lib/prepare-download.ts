/** Sentinel-1 full scenes are built in the background. A direct click would save the 202 body. */
export function needsPreparedDownload(href: string): boolean {
  return href.includes("source=sentinel-1") && !href.includes("clip=1");
}

export async function savePreparedDownload(href: string): Promise<void> {
  for (let attempt = 0; attempt < 900; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await fetch(href, { method: "HEAD", cache: "no-store" });
    } catch {
      response = null;
    }
    if (response?.status === 200) {
      const link = document.createElement("a");
      link.href = href;
      link.download = "";
      document.body.append(link);
      link.click();
      link.remove();
      return;
    }
    if (response && response.status !== 202) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
