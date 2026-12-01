# Nadir

[Live app](https://nadir.apps.grok.bot)

Nadir finds satellite and aerial imagery for a place or a polygon. The map is the main view. Search a place, type latitude and longitude, draw a rectangle, or upload a boundary, then compare what the connected catalogs actually return.

Nadir does not index every image or every provider. The catalogs it searches, and the ones it only links to, are listed below and in the app under **Catalogs**.

## Run it

```bash
npm install
npm run dev
```

Open http://127.0.0.1:3457. No API key is required. `npm test` runs the unit tests, and `npm run lint` checks the project. Installing the packages also copies MapLibre's map worker into `public/` so the map can load tiles.

## How to use it

- Search a place or address, or type coordinates with latitude first (`37.7749, -122.4194` or `37.7749 N, 122.4194 W`).
- Draw a rectangle, or drop a GeoJSON, KML, KMZ, or zipped shapefile (`.shp`, `.dbf`, and `.shx`) onto the map. The polygon is the search area.
- **Search this area** uses the current map view. Views larger than about 200 by 200 km (40,000 km²) are refused.
- Filter **All**, **Free**, or **Paid**. Free scenes come from the catalogs that are searched. **Free** also lists Copernicus Data Space and USGS EarthExplorer as links that need your own free account. **Paid** lists PlanetScope, SkySat, Maxar, and Airbus as quote-only cards. PlanetScope and SkySat open Planet Explorer at the current view. Copernicus and EarthExplorer open at the current area, and a Sentinel or Landsat scene also links to that provider at the scene. None of those portal cards is a scene.
- Select a scene to show it on the map. Sentinel-2, Sentinel-1, Landsat, HLS, NAIP, Copernicus DEM, and Maxar Open Data (when a visual file is published) load tiles from the original file. Sentinel-1 is drawn from VV in decibels. A quick image is only a fallback. The basemap menu can be set to None to hide the reference map. The X on the search outline hides that outline without clearing the search; the area label shows it again. Clear removes the area. The ruler measures distance, area, or a point without changing the search.
- Download is offered only when the catalog publishes an authorized file. Landsat, NAIP, HLS, and Copernicus DEM downloads are short-lived public links from Planetary Computer. Paid imagery is not purchased inside Nadir.
- **4× upscale** on a Sentinel-2, HLS, or Landsat scene writes a GeoTIFF of the area. Sentinel-2 uses SEN2SR. HLS and Landsat use Satlas Super-Resolution. Other catalogs are not upscaled.
- **Download area** clips a COG (Sentinel-2, Sentinel-1, HLS, Landsat, NAIP, Copernicus DEM) to the search area. **Download full scene** is the original file. Other sources keep a single download.
- **Download weather** writes an ASCII `.wea` file for the center of a drawn area, or for a location point when no area is drawn. On an NLDAS-2 land cell it uses NLDAS-2 hourly data and the server reads `EARTHDATA_TOKEN`. Outside that land grid it uses ERA5 hourly single levels when `CDS_API_KEY` is set, and the button stays hidden without that value. Both cover January 1 of the current year through the latest complete America/Chicago day (ERA5 stops five days back). Without the value that source needs, the download is unavailable.
- Favorites are stored in this browser only (`localStorage`, up to 100). Share copies a link to the view, the area, the filters, and the selected result when there is one. A shared link searches the public catalogs again. It does not sign the recipient into a provider.

## Catalogs that are searched

| Catalog | Where it comes from | What you can do |
| --- | --- | --- |
| Sentinel-2 Collection 1 Level-2A | [Element 84 Earth Search](https://earth-search.aws.element84.com) | Tiles from the public true-color GeoTIFF. About 10 m. |
| Sentinel-1 Level-1 GRD | Element 84 Earth Search | VV tiles in decibels, plus the public measurement file. About 20 m. Files are large. |
| Landsat Collection 2 Level-2 | [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com) | Color tiles from the scene and band downloads through a short-lived public link. 30 m optical. |
| HLS | Microsoft Planetary Computer | Harmonized Landsat Sentinel-2, HLSL30 and HLSS30 v2.0. 30 m. Cloud cover and dates apply. The download is the red band. |
| NAIP | Microsoft Planetary Computer | US aerial orthophotos, usually 0.60 m or 1 m. Tiles from the GeoTIFF, plus a download link. |
| Copernicus DEM | Microsoft Planetary Computer | GLO-30 elevation. One-degree tiles for the area. The date is the product date, and cloud cover does not apply. |
| OpenAerialMap | [imagery.hotosm.org](https://imagery.hotosm.org) | Community uploads only. Most places have none. License is whatever the contributor recorded. The scene link opens that image on the HOT imagery map. |
| Maxar Open Data | Bundled event list from the public STAC catalog | Disaster-response events, not every scene. A visual scene is drawn when the catalog publishes one. CC BY-NC 4.0. Refresh with `npm run maxar-index`. |

Each search returns up to 12 of the newest scenes per optical or radar catalog, and up to 8 overlapping Maxar events. A source can fail on its own; the others still appear, with the error named in the panel.

The default date range is the last three years, so a recent NAIP flight is included. Presets cover 90 days, 1 year, 3 years, and 5 years. The maximum span is 10 years. Cloud cover defaults to 40% and applies to Sentinel-2, Landsat, and HLS. Dragging the limit hides scenes already loaded that are cloudier, and raising it above that search runs the search again. Radar, NAIP, Copernicus DEM, OpenAerialMap, and scenes that omit cloud cover stay in the list. Copernicus DEM is not filtered by the search dates. Scene footprints stay hidden until Show footprints is on; the selected scene can still outline. Sort the returned scenes by date, by resolution, or by cloud cover.

## Portals that are linked, not searched

| Portal | What it is | What Nadir does |
| --- | --- | --- |
| [Copernicus Data Space](https://browser.dataspace.copernicus.eu/) | Official Sentinel-2 and Sentinel-1 archive | Link only. A free Copernicus account is required there. Nadir already searches a public AWS mirror of the same missions. |
| [USGS EarthExplorer](https://earthexplorer.usgs.gov/) | Official USGS catalog, including Landsat | Link only. A free USGS account is required to order files. Landsat results in Nadir come from Planetary Computer. |
| [Planet Explorer](https://www.planet.com/explorer/) — PlanetScope | Commercial daily imagery, about 3.7 m | Quote only. The archive is not searched. |
| Planet Explorer — SkySat | Commercial high-resolution imagery, about 0.50 m | Quote only. Separate from PlanetScope so the two products are not mixed. |
| [Maxar Discover](https://xpress.maxar.com/) | WorldView and GeoEye | Quote only. Separate from Maxar Open Data. The site has no place in the URL, so the link opens Discover for you to sign in. |
| [Airbus OneAtlas](https://data.oneatlas.airbus.com/) | Pléiades Neo and SPOT | Quote only. The site has no place in the URL, so the link opens OneAtlas Data for you to sign in. |

Nadir does not call the commercial APIs. An unauthenticated search would spend someone else’s quota or fail closed. Opening the provider is the ordering path. A shared link does not include a scene, a price, or a login.

## Basemap

The satellite, cloudless, and street backgrounds are reference maps for navigation (Esri World Imagery, EOX Sentinel-2 cloudless 2021, and OpenFreeMap). They are not scenes in the results, and they are not a download.

## Credentials

None. Do not put a provider key in `NEXT_PUBLIC_` or in client code.

To add a catalog later, add a server-side source next to the profiles in `lib/server/search.ts` and a matching entry in `lib/catalog.ts`. Keep tokens in server environment variables, allowlist any preview or download host, and describe the license in the catalog entry. If the provider requires an account, follow the commercial cards: link out, and say that a shared result needs the recipient’s own access.

## Limits

- Searches are limited to 40,000 km² and 2,000 polygon vertices.
- In-memory rate limits use the hosting platform's client address: 40 geocodes, 20 searches, 60 item lookups, 180 previews, 700 tiles, 40 download links, and 4 upscales per minute. When that address is absent, each visitor is limited separately. They reset when the server process restarts.
- A 4× upscale reads at most 192 source pixels on a side so it can finish on CPU. The GeoTIFF keeps the scene projection, with the pixel size divided by 4.
- Place search uses the public [Photon](https://photon.komoot.io) geocoder.
- Previews and tiles are proxied from an allowlist of provider hosts. The browser never chooses the upstream URL.
- Favorites never leave the browser. A polygon that would make a share link longer than about 6,000 characters is replaced by its bounding box, and the share dialog says so.
- Maxar Open Data in the app is the snapshot in `data/maxar-events.json`. `npm run maxar-index` refreshes it from the public catalog.

## Credit

Developed by Jose Luis Landivar Scott.

Nadir is a personal project and is not affiliated with or endorsed by Texas A&M AgriLife Research.

How to cite: Landivar Scott, Jose Luis. Nadir. 2026.

## License

Nadir is released under the MIT License. See [LICENSE](LICENSE).

Imagery licenses stay with the providers: Copernicus Sentinel data, USGS/NASA public domain, USDA public domain, LP DAAC terms for HLS, the Copernicus license for Copernicus DEM, contributor terms on OpenAerialMap, and CC BY-NC 4.0 for Maxar Open Data. Basemap attribution is on the map. Do not commit provider credentials. This repository reads no API keys. If a later catalog needs a token, put it in a server environment variable that is not prefixed with `NEXT_PUBLIC_`.
