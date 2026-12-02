import { AOI_CLEAR_SOURCES, sceneCloudPercent } from "@/lib/analysis";
import { formatAcquired, formatCloudCover, formatGroupedNumber } from "@/lib/format";
import { PT, PT_PATTERNS } from "@/lib/i18n-pt";
import type { ImageryResult } from "@/lib/types";

export type Locale = "en" | "es" | "pt";
export { PT };

const STORAGE_KEY = "nadir-locale";

let locale: Locale | null = null;
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  if (locale) return locale;
  if (typeof window === "undefined") return "en";
  const stored = window.localStorage.getItem(STORAGE_KEY);
  locale = stored === "es" || stored === "pt" ? stored : "en";
  return locale;
}

export function setLocale(next: Locale) {
  locale = next;
  if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, next);
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** English source text to Latin American Spanish. Product names stay as written. */
export const ES: Record<string, string> = {
  Language: "Idioma",
  "Zoom in": "Acercar",
  "Zoom out": "Alejar",
  "Find my location": "Mi ubicación",
  "Cancel drawing": "Cancelar el dibujo",
  "Draw a search area": "Dibujar un área de búsqueda",
  Measure: "Medir",
  Favorites: "Favoritos",
  Share: "Compartir",
  Distance: "Distancia",
  Area: "Área",
  Point: "Punto",
  Perimeter: "Perímetro",
  Clear: "Borrar",
  "Map style": "Estilo del mapa",
  Satellite: "Satélite",
  Cloudless: "Sin nubes",
  Streets: "Calles",
  None: "Ninguno",
  "Upload an area": "Subir un área",
  Boundary: "Subir área",
  "GeoJSON, KML, KMZ, or zipped shapefile.": "GeoJSON, KML, KMZ o shapefile (.zip).",
  "Choose file": "Elegir archivo",
  "The file could not be used.": "No se pudo usar el archivo.",
  "Enter coordinates": "Escribir coordenadas",
  "Latitude and longitude": "Latitud y longitud",
  Latitude: "Latitud",
  Longitude: "Longitud",
  "Latitude must be a number from -90 to 90.": "La latitud debe ser un número entre -90 y 90.",
  "Longitude must be a number from -180 to 180.": "La longitud debe ser un número entre -180 y 180.",
  Go: "Ir",
  "Search places or coordinates": "Buscar lugares o coordenadas",
  Searching: "Buscando",
  "Go to these coordinates": "Ir a estas coordenadas",
  "Place search is unavailable. Try coordinates.": "La búsqueda de lugares no está disponible. Prueba con coordenadas.",
  "No matching places.": "No hay lugares que coincidan.",
  "Place search is unavailable right now. Enter coordinates or move the map.": "La búsqueda de lugares no está disponible ahora. Escribe coordenadas o mueve el mapa.",
  "Too many place searches. Wait a moment and try again.": "Demasiadas búsquedas de lugares. Espera un momento e inténtalo de nuevo.",
  "Drag a rectangle, or click points and click the start to close. Esc cancels.": "Arrastra un rectángulo, o marca puntos y haz clic en el inicio para cerrar. Esc cancela.",
  "Searching catalogs…": "Buscando catálogos…",
  "Zoom in to search this view": "Acércate para buscar en esta vista",
  "Search this area": "Buscar en esta área",
  Saved: "Guardado",
  Save: "Guardar",
  "Clear area": "Borrar el área",
  "Find imagery for a place": "Busca imágenes de un lugar",
  "Search a place, coordinates, a box, or a boundary.": "Busca un lugar, coordenadas, un recuadro o un límite.",
  About: "Acerca de",
  Show: "Mostrar",
  Hide: "Ocultar",
  "Download area": "Descargar área",
  "Download full scene": "Descargar escena completa",
  Download: "Descargar escena completa",
  "Preparing file…": "Preparando archivo…",
  "Download selected ({n})": "Descargar seleccionadas ({n})",
  "Scene details": "Detalles de la escena",
  "Share this view": "Compartir esta vista",
  Copied: "Copiado",
  "Copy link": "Copiar enlace",
  "Hide area outline": "Ocultar el contorno del área",
  Close: "Cerrar",
  "Close panel": "Cerrar el panel",
  "Back to results": "Volver a los resultados",
  Imagery: "Imágenes",
  "Saved in this browser only.": "Guardado solo en este navegador.",
  "Public catalogs for this area": "Catálogos públicos de esta área",
  Cost: "Costo",
  all: "todas",
  free: "gratis",
  paid: "de pago",
  "90 days": "90 días",
  "1 year": "1 año",
  "3 years": "3 años",
  "5 years": "5 años",
  From: "Desde",
  To: "Hasta",
  "Maximum cloud cover": "Cobertura de nubes máxima",
  Sort: "Ordenar",
  Newest: "Más reciente",
  Oldest: "Más antigua",
  "Finest resolution": "Mayor resolución",
  "Least cloudy": "Menos nubes",
  "Show 12 more": "Mostrar 12 más",
  NDVI: "NDVI",
  "Download NDVI": "Descargar NDVI",
  "Download weather": "Descargar clima",
  "Area saved": "Área guardada",
  "Save area": "Guardar área",
  Sources: "Fuentes",
  "Show footprints": "Mostrar huellas",
  Error: "Error",
  "No scenes. Widen the dates or the area.": "No hay escenas. Amplía las fechas o el área.",
  Portals: "Portales",
  Quotes: "Cotizaciones",
  Link: "Portal",
  "Not searched": "No buscado",
  Date: "Fecha",
  Resolution: "Resolución",
  Cloud: "Nubosidad",
  "Cloud over your area": "Nubes en tu área",
  "Cloud (whole tile)": "Nubes (tesela completa)",
  "AOI clear %": "% despejado del área",
  License: "Licencia",
  "Not provided": "No indicado",
  "Not applicable": "No aplica",
  "Download 4× upscale": "Descargar (ampliado 4×)",
  "Visual only, not reflectance": "Solo visual, no es reflectancia",
  "Creating 4× file…": "Creando archivo 4×…",
  "Area too large for 4×. Draw a smaller area.": "El área es demasiado grande para 4×. Dibuja un área más chica.",
  "Couldn't create the 4× file.": "No se pudo crear el archivo 4×.",
  "Saved scene": "Escena guardada",
  "Save scene": "Guardar escena",
  Open: "Abrir",
  "Nothing saved in this browser.": "No hay nada guardado en este navegador.",
  Remove: "Quitar",
  "Select all": "Seleccionar todo",
  "About Nadir": "Acerca de Nadir",
  "Nadir searches the catalogs below and no others. The satellite background is a reference map, not a scene from these catalogs.": "Nadir busca en los catálogos de abajo y en ningún otro. El fondo satelital es un mapa de referencia, no una escena de estos catálogos.",
  Searched: "Buscados",
  "Official portals, not searched": "Portales oficiales, no buscados",
  "Quote only, not searched": "Solo cotización, no buscados",
  "Coverage. ": "Cobertura. ",
  "Resolution. ": "Resolución. ",
  "Preview. ": "Vista previa. ",
  "Download. ": "Descarga. ",
  "License. ": "Licencia. ",
  "Limit. ": "Limitación. ",
  "What this does not cover": "Qué no cubre",
  "Developed by Jose Luis Landivar Scott": "Desarrollado por Jose Luis Landivar Scott",
  "Nadir is a personal project and is not affiliated with or endorsed by Texas A&M AgriLife Research.": "Nadir es un proyecto personal y no está afiliado ni respaldado por Texas A&M AgriLife Research.",
  "How to cite: Landivar Scott, Jose Luis. Nadir. 2026.": "Cómo citar: Landivar Scott, Jose Luis. Nadir. 2026.",
  "Released under the MIT License.": "Publicado bajo la licencia MIT.",
  "Searched · free": "Buscado · gratis",
  "Link only · free account": "Solo enlace · cuenta gratis",
  "Link only · quote": "Solo enlace · cotización",
  Location: "Ubicación",
  "Search area": "Área de búsqueda",
  "Map view": "Vista del mapa",
  "Drawn area": "Área dibujada",
  "Saved area": "Área guardada",
  "Provider link": "Enlace del proveedor",
  segment: "tramo",
  Opacity: "Opacidad",
  Coastal: "Aerosol costero",
  Cirrus: "Cirros",
  Fmask: "Fmask",
  Thermal: "Térmica",
  "Red edge": "Borde rojo",
  "Water vapor": "Vapor de agua",
  "Fmask full": "Fmask completa",
  "Thermal full": "Térmica completa",
  "Visual (RGB, 8-bit)": "Visual (RGB, 8 bits)",
  "Reflectance (L2A)": "Reflectancia (L2A)",
  "Red edge and SWIR": "Borde rojo y SWIR",
  SCL: "SCL",
  All: "Todo",
  Free: "Gratis",
  Paid: "De pago",
  "Free account": "Cuenta gratis",
  "Quote required": "Se requiere cotización",
  "Open download": "Descarga abierta",
  "Download not listed": "Descarga no listada",
  "Download link not published": "Enlace de descarga no publicado",
  "Free with restrictions": "Gratis con restricciones",
  "Order from provider": "Pedir al proveedor",
  "Sign in at the provider": "Entrar en el sitio del proveedor",
  "Public domain": "Dominio público",
  "Public domain.": "Dominio público.",
  "No preview": "Sin vista previa",
  "No area selected": "No hay un área seleccionada",
  "Choose at least one catalog.": "Elige al menos un catálogo.",
  "The imagery search failed.": "Falló la búsqueda de imágenes.",
  "This catalog failed.": "Este catálogo falló.",
  "Unknown catalog.": "Catálogo desconocido.",
  "The shared scene is not in these results.": "La escena compartida no está en estos resultados.",
  "The file could not be read.": "No se pudo leer el archivo.",
  "Zoom in. Searches are limited to about 200 by 200 km.": "Acércate. Las búsquedas se limitan a unos 200 por 200 km.",
  "This view cannot be searched.": "No se puede buscar en esta vista.",
  "Scene saved in this browser.": "Escena guardada en este navegador.",
  "Area saved in this browser.": "Área guardada en este navegador.",
  "This link opens the current map view in Nadir and searches the public catalogs again. It does not sign anyone into a provider.": "Este enlace abre la vista actual del mapa en Nadir y vuelve a buscar en los catálogos públicos. No inicia sesión en ningún proveedor.",
  "Copy failed. Select the link and copy it manually.": "No se pudo copiar. Selecciona el enlace y cópialo a mano.",
  "That rectangle cannot be searched.": "No se puede buscar en ese rectángulo.",
  "The shared polygon was shortened to its bounding box.": "El polígono compartido se redujo a su rectángulo envolvente.",
  "The polygon was too long, so the link uses its bounding box.": "El polígono era demasiado largo, así que el enlace usa su rectángulo envolvente.",
  "This browser blocked saving. Favorites stay on this device only, and its storage may be full.": "Este navegador bloqueó el guardado. Los favoritos se quedan solo en este dispositivo y puede que el almacenamiento esté lleno.",
  "Only the newest 100 favorites are kept in this browser.": "En este navegador solo se conservan los 100 favoritos más recientes.",
  "This browser does not share location. Draw an area or type a place instead.": "Este navegador no comparte la ubicación. Dibuja un área o escribe un lugar.",
  "Finding your location timed out. Try again, or draw an area or type a place.": "Se agotó el tiempo para obtener tu ubicación. Inténtalo de nuevo, o dibuja un área o escribe un lugar.",
  "Location permission was denied.": "Se negó el permiso de ubicación.",
  "The start date must be before the end date.": "La fecha inicial debe ser anterior a la final.",
  "Choose a date range of 10 years or less.": "Elige un rango de 10 años o menos.",
  "Those dates are outside the range Nadir can search.": "Esas fechas están fuera del rango que Nadir puede buscar.",
  "Those coordinates are not numbers.": "Esas coordenadas no son números.",
  "Latitude must be between -90 and 90. Put latitude first, then longitude.": "La latitud debe estar entre -90 y 90. Escribe primero la latitud y después la longitud.",
  "Latitude must be between -90 and 90, and longitude between -180 and 180.": "La latitud debe estar entre -90 y 90, y la longitud entre -180 y 180.",
  "The area has invalid coordinates.": "El área tiene coordenadas inválidas.",
  "This area spans too much of the globe. Split it or draw a smaller one.": "Esta área cubre demasiado del globo. Divídela o dibuja una más chica.",
  "This area is too large to search. Zoom in or draw a box up to about 200 by 200 km.": "Esta área es demasiado grande para buscar. Acércate o dibuja un recuadro de hasta unos 200 por 200 km.",
  "The area geometry is missing.": "Falta la geometría del área.",
  "Only polygon areas can be searched.": "Solo se pueden buscar áreas poligonales.",
  "The polygon has no coordinates.": "El polígono no tiene coordenadas.",
  "The polygon has no rings.": "El polígono no tiene anillos.",
  "A polygon ring needs at least four positions.": "Un anillo del polígono necesita al menos cuatro posiciones.",
  "A coordinate pair is incomplete.": "Falta un valor en un par de coordenadas.",
  "A coordinate is not a number.": "Una coordenada no es un número.",
  "Coordinates must be longitude and latitude in degrees. Export the file as WGS84 (EPSG:4326).": "Las coordenadas deben ser longitud y latitud en grados. Exporta el archivo como WGS84 (EPSG:4326).",
  "This polygon has too many vertices. Simplify it and upload it again.": "Este polígono tiene demasiados vértices. Simplifícalo y súbelo de nuevo.",
  "Simplifying the polygon removed its boundary.": "Al simplificar el polígono se perdió su límite.",
  "The file is empty.": "El archivo está vacío.",
  "Files need to be 20 MB or smaller.": "Los archivos deben pesar 20 MB o menos.",
  "Use a GeoJSON, KML, KMZ, or zipped shapefile.": "Usa un GeoJSON, KML, KMZ o shapefile (.zip).",
  "This KML file could not be read.": "No se pudo leer este archivo KML.",
  "No polygon was found. Points and lines cannot define a search area.": "No se encontró un polígono. Los puntos y las líneas no definen un área de búsqueda.",
  "No polygon was found in this file.": "No se encontró un polígono en este archivo.",
  "Points and lines in the file were ignored.": "Se ignoraron los puntos y las líneas del archivo.",
  "This archive could not be opened. Shapefiles need to be a zip of the component files.": "No se pudo abrir este archivo. Un shapefile debe ir en un zip con sus archivos componentes.",
  "The shapefile could not be read. Export it as WGS84 (EPSG:4326) and zip the component files.": "No se pudo leer el shapefile. Expórtalo como WGS84 (EPSG:4326) y comprime los archivos componentes.",
  "If the shapefile included a .prj, coordinates were reprojected to longitude and latitude when possible.": "Si el shapefile incluía un .prj, las coordenadas se reproyectaron a longitud y latitud cuando fue posible.",
  "The KML inside the archive could not be read.": "No se pudo leer el KML dentro del archivo.",
  "This KMZ archive does not contain a KML file.": "Este archivo KMZ no contiene un KML.",
  "This zip does not contain a shapefile or KML. Include the .shp, .dbf, and .shx files.": "Este zip no contiene un shapefile ni un KML. Incluye los archivos .shp, .dbf y .shx.",
  "Too many imagery searches. Wait a moment and try again.": "Demasiadas búsquedas de imágenes. Espera un momento e inténtalo de nuevo.",
  "Too many download links. Wait a moment and try again.": "Demasiados enlaces de descarga. Espera un momento e inténtalo de nuevo.",
  "Too many map tiles. Wait a moment and try again.": "Demasiados mosaicos del mapa. Espera un momento e inténtalo de nuevo.",
  "Too many area readings. Wait a moment and try again.": "Demasiadas lecturas del área. Espera un momento e inténtalo de nuevo.",
  "Too many preview requests. Wait a moment and try again.": "Demasiadas vistas previas. Espera un momento e inténtalo de nuevo.",
  "Too many scene lookups. Wait a moment and try again.": "Demasiadas consultas de escenas. Espera un momento e inténtalo de nuevo.",
  "That download is not valid.": "Esa descarga no es válida.",
  "That download is not available.": "Esa descarga no está disponible.",
  "That preview host is not allowed.": "Ese servidor de vista previa no está permitido.",
  "The provider did not return a preview.": "El proveedor no devolvió una vista previa.",
  "The provider did not return an image.": "El proveedor no devolvió una imagen.",
  "The preview is too large to display.": "La vista previa es demasiado grande para mostrarla.",
  "That scene id is not valid.": "Ese identificador de escena no es válido.",
  "This scene has no browse image.": "Esta escena no tiene imagen de vista previa.",
  "This scene has no true-color image.": "Esta escena no tiene imagen en color verdadero.",
  "This catalog has no map tiles.": "Este catálogo no tiene mosaicos de mapa.",
  "That file is not in the catalog record.": "Ese archivo no está en el registro del catálogo.",
  "That file is not on a public download host Nadir can link to.": "Ese archivo no está en un servidor público al que Nadir pueda enlazar.",
  "That file has no HTTPS link.": "Ese archivo no tiene un enlace HTTPS.",
  "That file is not on a download host Nadir can use.": "Ese archivo no está en un servidor de descarga que Nadir pueda usar.",
  "No community uploads in this area and date range.": "No hay cargas de la comunidad en esta área y rango de fechas.",
  recently: "hace poco",
  Red: "Rojo",
  Green: "Verde",
  Blue: "Azul",
  "Near infrared": "Infrarrojo cercano",
  "Near-infrared": "Infrarrojo cercano",
  "Shortwave infrared 1": "Infrarrojo de onda corta 1",
  "Shortwave infrared 2": "Infrarrojo de onda corta 2",
  "Coastal aerosol": "Aerosol costero",
  Panchromatic: "Pancromática",
  Yellow: "Amarillo",
  "Thermal infrared": "Infrarrojo térmico",
  "Thermal infrared 1": "Infrarrojo térmico 1",
  "Thermal infrared 2": "Infrarrojo térmico 2",
  Undefined: "Sin definir",
  Bands: "Bandas",
  State: "Estado",
  "Tile ID": "Id. de tesela",
  Center: "Centro",
  "Size on the ground": "Tamaño en el terreno",
  "Image size": "Tamaño de la imagen",
  Projection: "Proyección",
  "File type": "Tipo de archivo",
  Producer: "Productor",
  Platform: "Plataforma",
  Grid: "Cuadrícula",
  "Radar mode": "Modo de radar",
  Polarizations: "Polarizaciones",
  "Sun elevation": "Elevación solar",
  "Cloud-optimized GeoTIFF": "GeoTIFF optimizado para la nube",
  "WGS 84": "WGS 84",
  "WGS 84 / Pseudo-Mercator": "WGS 84 / Seudo-Mercator",
  "NAD83 / Conus Albers": "NAD83 / Albers Conus",
  "Aerial upload": "Carga aérea",
  "Original image": "Imagen original",
  "Open OpenAerialMap": "Abrir OpenAerialMap",
  "No tile preview was published.": "No se publicó una vista previa en mosaicos.",
  "Map tiles published with the upload. They are a preview, not a guarantee that the original file is the same resolution.": "Mosaicos publicados con la carga. Son una vista previa, no una garantía de que el archivo original tenga la misma resolución.",
  "The original file is hosted by the contributor or their storage, not by Nadir.": "El archivo original lo aloja quien lo contribuyó o su almacenamiento, no Nadir.",
  "No full-resolution file link was published.": "No se publicó un enlace al archivo de resolución completa.",
  "License text is whatever the contributor recorded.": "El texto de la licencia es el que registró quien contribuyó.",
  "The contributor did not record a license.": "Quien contribuyó no registró una licencia.",
  Sensor: "Sensor",
  "Upload title": "Título de la carga",
  "Community upload. It may cover only a few city blocks.": "Carga de la comunidad. Puede cubrir solo unas cuadras.",
  "This upload is listed from the public OpenAerialMap catalog. The recipient does not need an account to view it. The contributor's license still applies.": "Esta carga viene del catálogo público de OpenAerialMap. Quien recibe el enlace no necesita una cuenta para verla. La licencia de quien contribuyó sigue aplicando.",
  "No preview is available for the event as a whole.": "No hay una vista previa del evento completo.",
  "This entry is an event made of many scenes. Full-resolution files are linked from the event catalog, under the non-commercial license.": "Esta entrada es un evento formado por muchas escenas. Los archivos de resolución completa están enlazados desde el catálogo del evento, bajo la licencia no comercial.",
  "Open event catalog": "Abrir el catálogo del evento",
  "Event start": "Inicio del evento",
  "Event end": "Fin del evento",
  Match: "Coincidencia",
  "The event extent intersects your area. Individual scenes may cover only part of it.": "La extensión del evento cruza tu área. Las escenas individuales pueden cubrir solo una parte.",
  "Non-commercial license (CC BY-NC 4.0).": "Licencia no comercial (CC BY-NC 4.0).",
  "Nadir did not list every scene in the event.": "Nadir no listó cada escena del evento.",
  "The recipient can open this event in Nadir without a Maxar account. Downloading scenes still means accepting Maxar's non-commercial terms. This does not include commercial Maxar imagery.": "Quien recibe el enlace puede abrir este evento en Nadir sin una cuenta de Maxar. Descargar escenas igual implica aceptar las condiciones no comerciales de Maxar. Esto no incluye imágenes comerciales de Maxar.",
  "Disaster-response activation. Not a continuous archive.": "Activación de respuesta a desastres. No es un archivo continuo.",
  "Non-commercial use, with attribution. This is not a commercial Maxar license.": "Uso no comercial, con atribución. No es una licencia comercial de Maxar.",
  "Typical of the WorldView and GeoEye scenes in this program. The event index does not publish one measured resolution.": "Típico de las escenas WorldView y GeoEye de este programa. El índice del evento no publica una resolución medida.",
  "CC BY-NC 4.0": "CC BY-NC 4.0",
  "Typical product specification. Nadir did not find a scene, so this is not a measured resolution.": "Especificación típica del producto. Nadir no encontró una escena, así que esto no es una resolución medida.",
  "The provider sets the license after purchase.": "El proveedor define la licencia después de la compra.",
  "The provider still requires your own free registration. Nadir does not hold that login.": "El proveedor igual exige tu propio registro gratis. Nadir no guarda ese acceso.",
  "This portal was not searched, so there is no scene to preview.": "Este portal no se buscó, así que no hay una escena para previsualizar.",
  "No preview. This card is a link, not an image Nadir retrieved.": "Sin vista previa. Esta ficha es un enlace, no una imagen que Nadir haya obtenido.",
  "A purchase, subscription, or provider account is required. Nadir cannot download this imagery.": "Se requiere una compra, una suscripción o una cuenta del proveedor. Nadir no puede descargar estas imágenes.",
  "Download from the provider after you sign in with your own free account. Nadir cannot fetch the file for you.": "Descarga desde el proveedor después de entrar con tu propia cuenta gratis. Nadir no puede traer el archivo por ti.",
  "Open provider": "Abrir el proveedor",
  "Area to take with you": "Área para llevar",
  "What was searched": "Qué se buscó",
  "Nothing on this portal. This card is only a link.": "Nada en este portal. Esta ficha es solo un enlace.",
  "This is not an image Nadir found, and there is no price. Copy the coordinates and request a quote in the provider's own catalog.": "Esto no es una imagen que Nadir haya encontrado, y no hay un precio. Copia las coordenadas y pide una cotización en el catálogo del proveedor.",
  "This is not an image Nadir found. The matching public mirror is searched separately. Opening this portal requires your own free account, and a shared link does not include that login.": "Esto no es una imagen que Nadir haya encontrado. El espejo público equivalente se busca aparte. Abrir este portal requiere tu propia cuenta gratis, y un enlace compartido no incluye ese acceso.",
  "A shared link opens this handoff in Nadir. It does not include a scene, a price, or access to the provider. The recipient needs their own account.": "Un enlace compartido abre este paso en Nadir. No incluye una escena, un precio ni acceso al proveedor. Quien lo recibe necesita su propia cuenta.",
  "A shared link opens this portal handoff in Nadir. It does not sign the recipient in. They need their own free account.": "Un enlace compartido abre este portal en Nadir. No inicia la sesión de quien lo recibe. Necesita su propia cuenta gratis.",
  "10 m for the true-color image and the blue, green, red, and near-infrared bands. Other bands are 20 m or 60 m.": "10 m para la imagen en color verdadero y las bandas azul, verde, roja e infrarrojo cercano. Las otras bandas son de 20 m o 60 m.",
  "The true-color GeoTIFF is the full-resolution color image. It is much larger than the browse preview on the map.": "El GeoTIFF en color verdadero es la imagen a color de resolución completa. Es mucho más grande que la vista previa del mapa.",
  "Browse JPEG fitted to the scene bounding box. It is not a precisely registered, full-resolution overlay.": "JPEG de vista previa ajustado al recuadro de la escena. No es una capa registrada con precisión ni de resolución completa.",
  "This scene is on a public catalog. The recipient does not need a provider account to preview or download it.": "Esta escena está en un catálogo público. Quien recibe el enlace no necesita una cuenta del proveedor para verla o descargarla.",
  "10 m terrain-corrected gamma0.": "gamma0 de 10 m corregido por el terreno.",
  "100 km tile from the global land archive.": "Tesela de 100 km del archivo global de tierra.",
  "Full resolution is 10 m terrain-corrected gamma0, not a color photo.": "La resolución completa es gamma0 de 10 m corregido por el terreno, no una foto a color.",
  "False-color tiles from 10 m gamma0. This is not the full-resolution download.": "Mosaicos en falso color a partir de gamma0 de 10 m. No es la descarga de resolución completa.",
  "This scene is on a public catalog. The recipient does not need a provider account. The file is large.": "Esta escena está en un catálogo público. Quien recibe el enlace no necesita una cuenta del proveedor. El archivo es grande.",
  "Radar swath. The footprint is the scene, not a color photo.": "Franja de radar. La huella es la escena, no una foto a color.",
  "30 m for the optical bands. The thermal band is 100 m.": "30 m para las bandas ópticas. La banda térmica es de 100 m.",
  "USGS and NASA Landsat data are in the public domain.": "Los datos Landsat de USGS y NASA son de dominio público.",
  "Landsat scene path and row.": "Path y row de la escena Landsat.",
  "There is no single true-color file. Full resolution is stored as separate spectral bands. The color on the map is a rendering.": "No hay un solo archivo en color verdadero. La resolución completa está en bandas espectrales separadas. El color del mapa es una representación.",
  "Rendered map tiles from the red, green, and blue bands. This is not the full-resolution download.": "Mosaicos del mapa representados a partir de las bandas roja, verde y azul. No es la descarga de resolución completa.",
  "Landsat is public. Nadir asks Planetary Computer for a short-lived download link when someone clicks a band. No account is required.": "Landsat es público. Nadir pide a Planetary Computer un enlace de descarga de corta duración cuando alguien elige una banda. No hace falta una cuenta.",
  "Ground sample distance published with the scene.": "Distancia de muestreo en el terreno publicada con la escena.",
  "USDA NAIP imagery is in the public domain.": "Las imágenes NAIP del USDA son de dominio público.",
  "United States aerial photography. A scene covers a local quarter-quad, not the whole country.": "Fotografía aérea de Estados Unidos. Una escena cubre un cuarto de cuadrángulo local, no todo el país.",
  "The orthophoto GeoTIFF is the full-resolution image. The map shows rendered tiles, not that file.": "El GeoTIFF de la ortofoto es la imagen de resolución completa. El mapa muestra mosaicos representados, no ese archivo.",
  "Georeferenced tiles rendered from the orthophoto. This is not the full-resolution download.": "Mosaicos georreferenciados a partir de la ortofoto. No es la descarga de resolución completa.",
  "NAIP is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.": "NAIP es público. Nadir pide a Planetary Computer un enlace de descarga de corta duración. No hace falta una cuenta.",
  "30 m surface reflectance, harmonized across Landsat and Sentinel-2.": "Reflectancia de superficie de 30 m, armonizada entre Landsat y Sentinel-2.",
  "Free to use. Cite LP DAAC and the HLS project.": "Uso libre. Cita a LP DAAC y al proyecto HLS.",
  "Sentinel-2 tile. The scene is HLSL30 or HLSS30 version 2.0.": "Tesela Sentinel-2. La escena es HLSL30 o HLSS30 versión 2.0.",
  "There is no single true-color file. The download is the red band. The color on the map is a rendering.": "No hay un solo archivo en color verdadero. La descarga es la banda roja. El color del mapa es una representación.",
  "HLS is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.": "HLS es público. Nadir pide a Planetary Computer un enlace de descarga de corta duración. No hace falta una cuenta.",
  "30 m global elevation.": "Elevación global de 30 m.",
  "Free to use. Please attribute Copernicus.": "Uso libre. Atribuye a Copernicus.",
  "One-degree elevation tile. The date is the product date, not a satellite pass.": "Tesela de elevación de un grado. La fecha es la del producto, no un paso del satélite.",
  "The GeoTIFF is the elevation model for this one-degree tile.": "El GeoTIFF es el modelo de elevación de esta tesela de un grado.",
  "Elevation tiles for this tile. This is not the full-resolution download.": "Mosaicos de elevación de esta tesela. No es la descarga de resolución completa.",
  "Copernicus DEM is public. Nadir asks Planetary Computer for a short-lived download link. No account is required.": "Copernicus DEM es público. Nadir pide a Planetary Computer un enlace de descarga de corta duración. No hace falta una cuenta.",
  "Free to use. Please attribute Copernicus Sentinel data.": "Uso libre. Atribuye los datos Copernicus Sentinel.",
  "Copernicus Sentinel Data Legal Notice": "Aviso legal de datos Copernicus Sentinel",
  "LP DAAC data policy": "Política de datos de LP DAAC",
  "Copernicus license": "Licencia de Copernicus",
  "Global optical imagery, about every 5 days.": "Imágenes ópticas globales, aproximadamente cada 5 días.",
  "Earth's land and coastal waters. Each scene is a 100 km tile.": "Tierras y aguas costeras. Cada escena es una tesela de 100 km.",
  "10 m true color. Other bands are 20 m or 60 m.": "Color verdadero de 10 m. Las otras bandas son de 20 m o 60 m.",
  "Free under the Copernicus Sentinel Data Legal Notice. Attribution is requested.": "Gratis según el Aviso legal de datos Copernicus Sentinel. Se pide atribución.",
  "The legacy pre-Collection-1 catalog is not searched, so the same pass is not listed twice.": "No se busca el catálogo anterior a Collection 1, para no listar dos veces el mismo paso.",
  Optical: "Óptica",
  "Browse JPEG fitted to the scene bounding box.": "JPEG de vista previa ajustado al recuadro de la escena.",
  "Public true-color GeoTIFF and spectral bands on AWS.": "GeoTIFF en color verdadero y bandas espectrales públicas en AWS.",
  "Global optical archive from Landsat 8 and 9.": "Archivo óptico global de Landsat 8 y 9.",
  "Worldwide. A given satellite repeats about every 16 days.": "Cobertura mundial. Un satélite dado repite aproximadamente cada 16 días.",
  "30 m optical bands. Thermal is 100 m.": "Bandas ópticas de 30 m. La térmica es de 100 m.",
  "Hosted by Microsoft Planetary Computer. USGS EarthExplorer is not queried.": "Alojado en Microsoft Planetary Computer. No se consulta USGS EarthExplorer.",
  "Color tiles rendered from the red, green, and blue bands.": "Mosaicos a color a partir de las bandas roja, verde y azul.",
  "Separate full-resolution bands through a short-lived Planetary Computer link. No account.": "Bandas de resolución completa por separado, con un enlace de corta duración de Planetary Computer. Sin cuenta.",
  "High-resolution aerial imagery of the United States.": "Imágenes aéreas de alta resolución de Estados Unidos.",
  "United States only, reflown every two or three years.": "Solo Estados Unidos, vuelto a fotografiar cada dos o tres años.",
  "Usually 0.60 m or 1 m. The scene record gives the exact value.": "Por lo general 0.60 m o 1 m. El registro de la escena da el valor exacto.",
  "A short date range often returns nothing, because NAIP is not collected every month.": "Un rango de fechas corto a menudo no devuelve nada, porque NAIP no se recoge cada mes.",
  Aerial: "Aérea",
  "Georeferenced tiles rendered from the orthophoto.": "Mosaicos georreferenciados a partir de la ortofoto.",
  "Full-resolution orthophoto through a short-lived Planetary Computer link. No account.": "Ortofoto de resolución completa con un enlace de corta duración de Planetary Computer. Sin cuenta.",
  "Radar that sees through clouds, day and night.": "Radar que ve a través de las nubes, de día y de noche.",
  "Worldwide. This is radar backscatter, not a color photograph.": "Cobertura mundial. Es retrodispersión de radar, no una fotografía a color.",
  Radar: "Radar",
  "False-color tiles from 10 m gamma0.": "Mosaicos en falso color a partir de gamma0 de 10 m.",
  "10 m gamma0 GeoTIFFs from Planetary Computer. A polarization file is large.": "GeoTIFF de gamma0 a 10 m desde Planetary Computer. Un archivo de polarización es grande.",
  "Terrain-corrected gamma0. This is radar backscatter, not a color photograph.": "Gamma0 corregido por el terreno. Es retrodispersión de radar, no una fotografía a color.",
  "Harmonized Landsat and Sentinel-2 surface reflectance.": "Reflectancia de superficie armonizada de Landsat y Sentinel-2.",
  "Global land. Each scene is one Sentinel-2 tile, from Landsat or Sentinel-2.": "Cada escena es una tesela de 30 m armonizada de Landsat y Sentinel-2.",
  "30 m.": "30 m.",
  "HLSL30 and HLSS30 version 2.0 are searched together. There is no single true-color file.": "Se buscan juntos HLSL30 y HLSS30 versión 2.0. No hay un solo archivo en color verdadero.",
  "The red band through a short-lived Planetary Computer link. No account.": "La banda roja, con un enlace de corta duración de Planetary Computer. Sin cuenta.",
  "Global elevation. One product, not a dated satellite pass.": "Elevación global. Un producto, no un paso fechado del satélite.",
  "Earth's land. Each result is a one-degree tile that meets the area.": "Tierras emergidas de todo el planeta. Cada resultado es una tesela de un grado que toca el área.",
  "Free under the Copernicus license. Attribution is requested.": "Gratis según la licencia de Copernicus. Se pide atribución.",
  "The date is the product date. The search dates do not hide this layer.": "La fecha es la del producto. Las fechas de búsqueda no ocultan esta capa.",
  Elevation: "Elevación",
  "Elevation tiles for the one-degree tile.": "Mosaicos de elevación de la tesela de un grado.",
  "The elevation GeoTIFF through a short-lived Planetary Computer link. No account.": "El GeoTIFF de elevación, con un enlace de corta duración de Planetary Computer. Sin cuenta.",
  "Uploads from projects, flights, and drones.": "Cargas de proyectos, vuelos y drones.",
  "Wherever someone has contributed. Coverage is sparse.": "Donde alguien haya contribuido. La cobertura es dispersa.",
  "Varies by upload. Often a few centimeters.": "Varía según la carga. A menudo, unos centímetros.",
  "Set by each contributor, often a Creative Commons license.": "La define cada persona que contribuye, a menudo una licencia Creative Commons.",
  "Files are hosted by the contributor. Some links go stale.": "Los archivos los aloja quien los contribuyó. Algunos enlaces dejan de funcionar.",
  "The contributor's map tiles, when they published a tile set.": "Los mosaicos de quien contribuyó, cuando publicó un conjunto.",
  "The original file when the catalog publishes an HTTPS link.": "El archivo original, cuando el catálogo publica un enlace HTTPS.",
  "High-resolution scenes released for disasters.": "Escenas de alta resolución publicadas para desastres.",
  "Only the footprints of published activations, not a standing global archive.": "Solo las huellas de las activaciones publicadas, no un archivo global permanente.",
  "Typically about 0.30–0.50 m. The event index has no single measured value.": "Por lo general unos 0.30–0.50 m. El índice del evento no tiene un solo valor medido.",
  "CC BY-NC 4.0. Non-commercial use, with attribution.": "CC BY-NC 4.0. Uso no comercial, con atribución.",
  "Nadir matches the event extent, then sends you to the event catalog for individual scenes.": "Nadir coincide con la extensión del evento y después te lleva al catálogo del evento para las escenas individuales.",
  "No event-wide preview is published in the index Nadir uses.": "El índice que usa Nadir no publica una vista previa de todo el evento.",
  "Scene files are linked from the event catalog, not downloaded from this list.": "Los archivos de las escenas se enlazan desde el catálogo del evento, no se descargan desde esta lista.",
  "Official Sentinel portal. A free account is required.": "Portal oficial de Sentinel. Se requiere una cuenta gratis.",
  "The same Sentinel-2 and Sentinel-1 missions Nadir searches through the public AWS mirror.": "Las mismas misiones Sentinel-2 y Sentinel-1 que Nadir busca en el espejo público de AWS.",
  "About 10 m for Sentinel-2 true color and about 20 m for Sentinel-1 radar.": "Unos 10 m para el color verdadero de Sentinel-2 y unos 20 m para el radar de Sentinel-1.",
  "Open Copernicus Browser": "Abrir Copernicus Browser",
  "Free under the Copernicus Sentinel Data Legal Notice after you register.": "Gratis según el Aviso legal de datos Copernicus Sentinel después de registrarte.",
  "This portal is not queried. Use a searched Sentinel scene to preview and download the public mirror. A shared link does not sign the recipient into Copernicus.": "Este portal no se consulta. Usa una escena Sentinel ya buscada para ver y descargar el espejo público. Un enlace compartido no inicia la sesión de Copernicus.",
  "Optical and radar": "Óptica y radar",
  "Not from this card. Select a searched Sentinel scene for a preview.": "No desde esta ficha. Elige una escena Sentinel buscada para ver una vista previa.",
  "Sign in at Copernicus Data Space and download from their archive with your own free account.": "Entra a Copernicus Data Space y descarga desde su archivo con tu propia cuenta gratis.",
  "Official USGS catalog. Downloads need a free account.": "Catálogo oficial de USGS. Las descargas necesitan una cuenta gratis.",
  "Landsat worldwide, plus other USGS collections Nadir does not search.": "Landsat en todo el mundo, más otras colecciones de USGS que Nadir no busca.",
  "Landsat optical bands are 30 m. Other USGS collections differ.": "Las bandas ópticas de Landsat son de 30 m. Las otras colecciones de USGS varían.",
  "Open EarthExplorer": "Abrir EarthExplorer",
  "Landsat is public domain. EarthExplorer still requires a free USGS registration to order files.": "Landsat es de dominio público. EarthExplorer igual exige un registro gratis de USGS para pedir archivos.",
  "EarthExplorer is not queried. Landsat in the results comes from Planetary Computer. A shared link does not include a USGS login.": "No se consulta EarthExplorer. El Landsat de los resultados viene de Planetary Computer. Un enlace compartido no incluye el acceso de USGS.",
  "Not from this card. Select a searched Landsat scene for rendered tiles.": "No desde esta ficha. Elige una escena Landsat buscada para ver los mosaicos.",
  "Order from EarthExplorer with your own free USGS account.": "Pide los archivos en EarthExplorer con tu propia cuenta gratis de USGS.",
  "Commercial daily optical imagery. Quote only.": "Imágenes ópticas comerciales diarias. Solo cotización.",
  "Global where Planet has collected PlanetScope imagery.": "Global, donde Planet haya recogido imágenes PlanetScope.",
  "About 3.7 m.": "Unos 3.7 m.",
  "Open Planet Explorer": "Abrir Planet Explorer",
  "Commercial license. Pricing is a subscription or a quote.": "Licencia comercial. El precio es una suscripción o una cotización.",
  "Nadir does not search Planet's archive and cannot show or download its scenes.": "Nadir no busca el archivo de Planet y no puede mostrar ni descargar sus escenas.",
  "Not available here.": "No disponible aquí.",
  "Open Planet Explorer with your own account.": "Abre Planet Explorer con tu propia cuenta.",
  "Commercial high-resolution tasking and archive. Quote only.": "Programación y archivo comercial de alta resolución. Solo cotización.",
  "Global where Planet has tasked or archived a SkySat collect.": "Global, donde Planet haya programado o archivado una toma de SkySat.",
  "About 0.50 m.": "Unos 0.50 m.",
  "Commercial license. Price requires a quote.": "Licencia comercial. El precio requiere una cotización.",
  "Nadir does not search SkySat. This card is not a scene and has no price.": "Nadir no busca SkySat. Esta ficha no es una escena y no tiene precio.",
  "Request a quote in Planet Explorer with your own account.": "Pide una cotización en Planet Explorer con tu propia cuenta.",
  "Commercial very-high-resolution archive.": "Archivo comercial de muy alta resolución.",
  "Global archive and tasking. This is separate from Maxar Open Data.": "Archivo y programación globales. Es aparte de Maxar Open Data.",
  "About 0.30 m panchromatic for recent WorldView satellites.": "Unos 0.30 m pancromáticos en los satélites WorldView recientes.",
  "Open Maxar Discover": "Abrir Maxar Discover",
  "Nadir does not search the commercial archive.": "Nadir no busca el archivo comercial.",
  "Open Maxar Discover with your own account.": "Abre Maxar Discover con tu propia cuenta.",
  "Commercial optical archive.": "Archivo óptico comercial.",
  "Global archive and tasking.": "Archivo y programación globales.",
  "About 0.30 m for Pléiades Neo and about 1.5 m for SPOT.": "Unos 0.30 m para Pléiades Neo y unos 1.5 m para SPOT.",
  "Open Airbus OneAtlas": "Abrir Airbus OneAtlas",
  "Nadir does not search the Airbus archive.": "Nadir no busca el archivo de Airbus.",
  "Open Airbus OneAtlas with your own account.": "Abre Airbus OneAtlas con tu propia cuenta.",
  "30 m global elevation model.": "Modelo de elevación global de 30 m.",
  "Harmonized Landsat-Sentinel, 30 m, 2-3 day revisit.": "Landsat y Sentinel armonizados, 30 m, revisita de 2 a 3 días.",
  "30 m multispectral, NASA/USGS, since 1982.": "Multiespectral de 30 m, NASA/USGS, desde 1982.",
  "Sub-meter imagery released for disaster events.": "Imágenes de menos de un metro publicadas para desastres.",
  "~0.6-1 m US aerial imagery, USDA.": "Imágenes aéreas de EE. UU. de ~0.6 a 1 m, USDA.",
  "Community-shared drone and aerial imagery.": "Imágenes de drones y aéreas compartidas por la comunidad.",
  "C-band radar, sees through clouds, 10 m.": "Radar en banda C, ve a través de las nubes, 10 m.",
  "10 m multispectral, ESA, 5-day revisit.": "Multiespectral de 10 m, ESA, revisita de 5 días.",
  "Nadir searches a fixed set of public catalogs. It does not index every satellite or aerial image.": "Nadir busca en un conjunto fijo de catálogos públicos. No indexa cada imagen satelital o aérea.",
  "Sentinel-2 results come from Element 84 Earth Search, a public AWS mirror. Sentinel-1 results are 10 m RTC from the Microsoft Planetary Computer. Copernicus Data Space is only a link, and a free account is required there.": "Los resultados de Sentinel-2 vienen de Element 84 Earth Search, un espejo público de AWS. Los de Sentinel-1 son RTC de 10 m del Microsoft Planetary Computer. Copernicus Data Space es solo un enlace, y allí se requiere una cuenta gratis.",
  "Landsat, NAIP, HLS, and Copernicus DEM come from the Microsoft Planetary Computer mirror. USGS EarthExplorer is only a link, and a free USGS account is required there.": "Landsat, NAIP, HLS y Copernicus DEM vienen del espejo de Microsoft Planetary Computer. USGS EarthExplorer es solo un enlace, y allí se requiere una cuenta gratis de USGS.",
  "OpenAerialMap only includes imagery people have uploaded. Most places have none.": "OpenAerialMap solo incluye imágenes que las personas han subido. En la mayoría de los lugares no hay ninguna.",
  "Maxar Open Data is a list of disaster-response events under a non-commercial license. It is not Maxar's commercial archive, and Nadir lists events rather than every scene inside them.": "Maxar Open Data es una lista de eventos de respuesta a desastres con licencia no comercial. No es el archivo comercial de Maxar, y Nadir lista eventos, no cada escena dentro de ellos.",
  "PlanetScope, SkySat, Maxar commercial, and Airbus are quote-only. Nadir does not search those archives and cannot show a price.": "PlanetScope, SkySat, Maxar comercial y Airbus son solo cotización. Nadir no busca esos archivos y no puede mostrar un precio.",
  "Sentinel-2, Landsat, HLS, NAIP, and Copernicus DEM draw tiles from the original file. Sentinel-1 draws false-color tiles from 10 m gamma0.": "Sentinel-2, Landsat, HLS, NAIP y Copernicus DEM dibujan mosaicos a partir del archivo original. Sentinel-1 dibuja mosaicos en falso color a partir de gamma0 de 10 m.",
  "The satellite basemap is only a reference mosaic for navigation. It is not one of the scenes in the results.": "El mapa base satelital es solo un mosaico de referencia para navegar. No es una de las escenas de los resultados.",
  "Search {name}": "Buscar {name}",
  "Cloud cover up to {n}%": "Nubosidad máxima: {n}%",
  "Opacity {n}%": "Opacidad {n}%",
  "{n} scenes": "{n} escenas",
  "Try {name}": "Probar {name}",
  "Latitude {lat}, longitude {lng}": "Latitud {lat}, longitud {lng}",
  "1 scene": "1 escena",
};

const PATTERNS: { pattern: RegExp; replace: string }[] = [
  { pattern: /^Showing the (.+) newest of (.+)\.$/, replace: "Se muestran las $1 más recientes de $2." },
  { pattern: /^([\d,]+) of ([\d,]+) scenes match the cloud filter$/, replace: "$1 de $2 escenas cumplen el filtro de nubes" },
  {
    pattern: /^No open-data events in these dates\. The bundled event list was generated (.+)\.$/,
    replace: "No hay eventos de datos abiertos en estas fechas. La lista incluida se generó el $1.",
  },
  {
    pattern: /^Event list generated (.+)\. These are disaster activations, not single scenes\.$/,
    replace: "Lista de eventos generada el $1. Son activaciones por desastre, no escenas individuales.",
  },
  {
    pattern: /^The catalog reported a ground sample distance of (.+), which Nadir did not convert\.$/,
    replace: "El catálogo indicó una distancia de muestreo en el terreno de $1, que Nadir no convirtió.",
  },
  { pattern: /^Only the first (\d+) polygons were used\.$/, replace: "Solo se usaron los primeros $1 polígonos." },
  {
    pattern: /^The shapefile zip is missing (.+)\. Include the \.shp, \.dbf, \.shx, and \.prj files\.$/,
    replace: "Al zip del shapefile le falta $1. Incluye los archivos .shp, .dbf, .shx y .prj.",
  },
  { pattern: /^(\d+), ([NSEW]{2}) quarter$/, replace: "$1, cuadrante $2" },
  { pattern: /UTM zone (\d+[NS])/, replace: "UTM zona $1" },
  { pattern: /^(\d+) scenes$/, replace: "$1 escenas" },
];

export function translate(language: Locale, text: string): string {
  if (language === "en" || !text) return text;
  return localize(translated(text, language), language);
}

function dictionary(language: "es" | "pt"): Record<string, string> {
  return language === "pt" ? PT : ES;
}

function patterns(language: "es" | "pt"): { pattern: RegExp; replace: string }[] {
  return language === "pt" ? PT_PATTERNS : PATTERNS;
}

function translated(text: string, language: "es" | "pt"): string {
  const table = dictionary(language);
  const exact = table[text];
  if (exact) return exact;
  for (const { pattern, replace } of patterns(language)) {
    if (pattern.test(text)) return text.replace(pattern, replace);
  }
  if (text.includes("\nsegment ")) return text.replaceAll("\nsegment ", `\n${table.segment} `);
  if (text.includes(", ")) {
    const parts = text.split(", ");
    if (parts.length > 1 && parts.some((part) => table[part])) return parts.map((part) => table[part] ?? part).join(", ");
  }
  return text;
}

const MONTHS: Record<"es" | "pt", Record<string, string>> = {
  es: { jan: "ene", feb: "feb", mar: "mar", apr: "abr", may: "may", jun: "jun", jul: "jul", aug: "ago", sep: "sep", oct: "oct", nov: "nov", dec: "dic" },
  pt: { jan: "jan", feb: "fev", mar: "mar", apr: "abr", may: "mai", jun: "jun", jul: "jul", aug: "ago", sep: "set", oct: "out", nov: "nov", dec: "dez" },
};

function localize(text: string, language: "es" | "pt"): string {
  const months = MONTHS[language];
  const dated = text.replace(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})\b/gi,
    (_, month: string, day: string, year: string) => `${Number(day)} ${months[month.slice(0, 3).toLowerCase()] ?? month} ${year}`,
  );
  return dated.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+(?=–|\s*(?:km²|m²|ha|km|nmi|m|%|°))/g, (token) => {
    const value = Number(token.replace(/,/g, ""));
    if (!Number.isFinite(value)) return token;
    const digits = token.includes(".") ? (token.split(".")[1]?.length ?? 0) : 0;
    return formatGroupedNumber(value, digits, language);
  });
}

export function fill(language: Locale, template: string, values: Record<string, string | number>): string {
  return translate(language, template).replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

export function shownAcquired(iso: string | null, label: string, language: Locale): string {
  if (!iso) return translate(language, label);
  return formatAcquired(iso, /\d:\d/.test(label), language);
}

export function shownCloudPair(result: ImageryResult, aoiCloud?: number | null): { area: string; tile: string } | null {
  if (result.sourceId !== "sentinel-2" || aoiCloud == null || !Number.isFinite(aoiCloud)) return null;
  return {
    area: formatCloudCover(aoiCloud, true),
    tile: result.cloudCover == null ? result.cloudLabel : formatCloudCover(result.cloudCover, true),
  };
}

export function shownCloudPairLabel(result: ImageryResult, language: Locale, aoiCloud?: number | null): string | null {
  const pair = shownCloudPair(result, aoiCloud);
  if (!pair) return null;
  return `${translate(language, "Cloud over your area")} ${translate(language, pair.area)} · ${translate(language, "Cloud (whole tile)")} ${translate(language, pair.tile)}`;
}

export function shownCloudLabel(result: ImageryResult, aoiClear?: number | null, aoiCloud?: number | null): string {
  if (!AOI_CLEAR_SOURCES.has(result.sourceId)) return result.cloudLabel;
  if (aoiClear === undefined && aoiCloud == null && result.sourceId !== "sentinel-2") return result.cloudLabel;
  const percent = sceneCloudPercent(result, aoiClear, aoiCloud);
  if (percent == null) return result.cloudLabel;
  return formatCloudCover(percent, true);
}

export function shownSceneLine(result: ImageryResult, language: Locale, aoiClear?: number | null, aoiCloud?: number | null): string {
  if (result.catalogLink) return translate(language, "Not searched");
  const when = shownAcquired(result.acquiredAt, result.acquiredLabel, language);
  const resolution = translate(language, result.resolutionLabel);
  const cloud = shownCloudLabel(result, aoiClear, aoiCloud);
  const hasCloud = AOI_CLEAR_SOURCES.has(result.sourceId)
    ? aoiClear != null || aoiCloud != null || result.cloudCover != null
    : result.cloudCover != null;
  return hasCloud ? `${when} · ${resolution} · ${translate(language, cloud)}` : `${when} · ${resolution}`;
}
