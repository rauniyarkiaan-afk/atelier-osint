import { gibsDate } from "./sources/weather";

export interface Basemap {
  id: string;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  maxNativeZoom?: number;
  subdomains?: string;
  note?: string;
}
export const BASEMAPS: Basemap[] = [
  { id: "dark", label: "Dark (CARTO)", url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>', maxZoom: 19, subdomains: "abcd", note: "Free for non-commercial use within CARTO's fair-use limits." },
  { id: "osm", label: "OpenStreetMap", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19, note: "OSMF tile usage policy applies (light use only)." },
  { id: "satellite", label: "Satellite (Esri World Imagery)", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community", maxZoom: 19, note: "Imagery dates vary by location and can be years old." },
  { id: "terrain", label: "Terrain (OpenTopoMap)", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)', maxZoom: 17, subdomains: "abc" },
  { id: "gibs", label: `NASA daily satellite (${gibsDate(1)})`, url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${gibsDate(1)}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`, attribution: 'Imagery: <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a> / VIIRS S-NPP', maxZoom: 12, maxNativeZoom: 9, note: "Yesterday's global mosaic; clouds included, gaps between orbits." },
];

export interface TileOverlay {
  id: string;
  label: string;
  url: string;
  attribution: string;
  opacity?: number;
  maxNativeZoom?: number;
  zIndex?: number;
}
export const STATIC_OVERLAYS: Record<string, TileOverlay> = {
  rail: { id: "rail", label: "Railways (OpenRailwayMap)", url: "https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png", attribution: 'Railways: <a href="https://www.openrailwaymap.org/">OpenRailwayMap</a> (CC-BY-SA)', opacity: 0.85, maxNativeZoom: 19 },
  seamarks: { id: "seamarks", label: "Sea marks (OpenSeaMap)", url: "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png", attribution: 'Sea marks: <a href="https://www.openseamap.org">OpenSeaMap</a> (CC-BY-SA)', opacity: 1, maxNativeZoom: 18 },
  labels: { id: "labels", label: "Place labels", url: "https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png", attribution: "&copy; CARTO", opacity: 0.9 },
};
