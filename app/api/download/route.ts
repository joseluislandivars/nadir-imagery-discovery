import { handleAssetDownload } from "@/lib/server/asset-download";

export function GET(request: Request) {
  return handleAssetDownload(request);
}

export function HEAD(request: Request) {
  return handleAssetDownload(request);
}
