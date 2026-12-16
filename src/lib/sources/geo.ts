// Geography: bundled boundaries/ports/lanes/cities, Nominatim search, Overpass infrastructure queries,
// point-in-polygon country lookup, and the AIS snapshot endpoint.
import { fetchSource } from "../net";
import { serverHeaders } from "../settings";
import type { IntelItem } from "../types";
import type { City } from "./weather";

export interface CountryFeature extends GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, { name: string; iso3: string; iso2: string; continent: string; labelX: number; labelY: number }> {}
let countriesP: Promise<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryFeature["properties"]>> | null = null;
export function loadCountryShapes() {
  countriesP ??= fetchSource<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryFeature["properties"]>>("bundled", "/data/countries-110m.json", { ttl: 0, proxy: false }).then((r) => r.data);
  countriesP.catch(() => (countriesP = null));
  return countriesP;
}
let admin1P: Promise<GeoJSON.FeatureCollection> | null = null;
export function loadAdmin1() {
  admin1P ??= fetchSource<GeoJSON.FeatureCollection>("bundled", "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_1_states_provinces.geojson", { ttl: 0 }).then((r) => r.data);
  admin1P.catch(() => (admin1P = null));
  return admin1P;
}
export async function loadCities(): Promise<City[]> {
  return (await fetchSource<City[]>("bundled", "/data/cities.json", { ttl: 0, proxy: false })).data;
}
export async function loadManifest() {
  return (await fetchSource<{ file: string; bytes: number; retrieved: string; title: string; source: string; sourceUrl: string; license: string }[]>("bundled", "/data/manifest.json", { ttl: 0, proxy: false })).data;
}

// ---------- point in polygon (for assigning ports/events to countries)
function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inPoly(x: number, y: number, poly: number[][][]) {
  if (!inRing(x, y, poly[0])) return false;
  for (let k = 1; k < poly.length; k++) if (inRing(x, y, poly[k])) return false;
  return true;
}
export function countryAt(fc: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryFeature["properties"]>, lon: number, lat: number) {
  for (const f of fc.features) {
    const g = f.geometry;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    if (polys.some((p) => inPoly(lon, lat, p as number[][][]))) return f.properties;
  }
  return null;
}
/** Nearest country within ~1.5° when the point is on a coastline the 1:110m shapes miss. */
export function nearestCountry(fc: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryFeature["properties"]>, lon: number, lat: number) {
  const direct = countryAt(fc, lon, lat);
  if (direct) return direct;
  let best: CountryFeature["properties"] | null = null;
  let bestD = 1.5 ** 2;
  for (const f of fc.features) {
    const g = f.geometry;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    for (const p of polys) for (const [x, y] of (p as number[][][])[0]) {
      const d = (x - lon) ** 2 + (y - lat) ** 2;
      if (d < bestD) {
        bestD = d;
        best = f.properties;
      }
    }
  }
  return best;
}
export function bboxOf(f: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>): [number, number, number, number] {
  let [w, s, e, n] = [180, 90, -180, -90];
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const p of polys) for (const [x, y] of p[0]) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [w, s, e, n];
}

// ---------- ports & shipping lanes
export interface Port { name: string; lat: number; lon: number; rank: number; website: string | null; country?: string; iso3?: string }
let portsP: Promise<Port[]> | null = null;
export function loadPorts(): Promise<Port[]> {
  portsP ??= (async () => {
    const [ports, shapes] = await Promise.all([fetchSource<Port[]>("bundled", "/data/ports.json", { ttl: 0, proxy: false }).then((r) => r.data), loadCountryShapes()]);
    return ports.map((p) => {
      const c = nearestCountry(shapes, p.lon, p.lat);
      return { ...p, country: c?.name, iso3: c?.iso3 };
    });
  })();
  portsP.catch(() => (portsP = null));
  return portsP;
}
export function portToItem(p: Port): IntelItem {
  return {
    id: `port-${p.name}-${p.lat}`,
    layer: "ports",
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    description: `Commercial port${p.country ? ` in ${p.country}` : ""}. Natural Earth scale rank ${p.rank} (lower = more prominent at small map scales).`,
    sourceId: "bundled",
    sourceName: "Natural Earth 1:10m Ports",
    sourceUrl: "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/ports/",
    reliability: "authoritative-dataset",
    freshness: "static-snapshot",
    category: "Port",
    related: p.website ? [{ label: "Port website (as listed in dataset)", url: /^https?:/.test(p.website) ? p.website : `https://${p.website}` }] : [],
    facts: [["Country (derived)", p.country ?? "—"], ["Scale rank", String(p.rank)]],
  };
}
let lanesP: Promise<GeoJSON.FeatureCollection> | null = null;
export function loadShippingLanes() {
  lanesP ??= fetchSource<GeoJSON.FeatureCollection>("bundled", "/data/shipping-lanes.json", { ttl: 0, proxy: false }).then((r) => r.data);
  lanesP.catch(() => (lanesP = null));
  return lanesP;
}

// ---------- Nominatim
export interface Place { name: string; lat: number; lon: number; type: string; bbox?: [number, number, number, number]; countryCode?: string }
export async function geocode(q: string): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=6&addressdetails=1`;
  const r = await fetchSource<{ display_name: string; lat: string; lon: string; type: string; addresstype?: string; boundingbox: string[]; address?: { country_code?: string } }[]>("nominatim", url, { ttl: 60 * 60_000 });
  return r.data.map((p) => ({
    name: p.display_name,
    lat: +p.lat,
    lon: +p.lon,
    type: p.addresstype ?? p.type,
    bbox: [+p.boundingbox[2], +p.boundingbox[0], +p.boundingbox[3], +p.boundingbox[1]],
    countryCode: p.address?.country_code?.toUpperCase(),
  }));
}

// ---------- Overpass infrastructure
export const INFRA_CATEGORIES: Record<string, { label: string; color: string; q: string; minZoom: number }> = {
  power: { label: "Power plants", color: "#fbbf24", q: 'nwr["power"="plant"]', minZoom: 6 },
  substation: { label: "Substations", color: "#f59e0b", q: 'nwr["power"="substation"]["voltage"~"^[2-9][0-9]{5}"]', minZoom: 8 },
  airport: { label: "Aerodromes", color: "#38bdf8", q: 'nwr["aeroway"="aerodrome"]["iata"]', minZoom: 6 },
  port: { label: "Ports & harbours", color: "#2dd4bf", q: 'nwr["landuse"="port"];nwr["industrial"="port"]', minZoom: 7 },
  rail: { label: "Rail stations", color: "#a78bfa", q: 'nwr["railway"="station"]["train"="yes"]', minZoom: 9 },
  bridge: { label: "Major bridges", color: "#f472b6", q: 'way["man_made"="bridge"]["name"]', minZoom: 9 },
  dam: { label: "Dams", color: "#60a5fa", q: 'nwr["waterway"="dam"]["name"]', minZoom: 7 },
  telecom: { label: "Telecom exchanges & data centres", color: "#c084fc", q: 'nwr["telecom"="data_center"];nwr["telecom"="exchange"]', minZoom: 9 },
};
export async function overpassInfra(categories: string[], bbox: [number, number, number, number], limit = 400) {
  const [w, s, e, n] = bbox;
  const b = `(${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})`;
  const parts = categories.flatMap((c) => INFRA_CATEGORIES[c].q.split(";").map((q) => `${q}${b};`));
  const query = `[out:json][timeout:25];(${parts.join("")});out center tags ${limit};`;
  const url = "https://overpass-api.de/api/interpreter";
  type El = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
  const r = await fetchSource<{ elements: El[]; osm3s?: { timestamp_osm_base?: string } }>("overpass", url, {
    ttl: 30 * 60_000,
    timeout: 35_000,
    init: { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `data=${encodeURIComponent(query)}` },
  });
  const items: IntelItem[] = [];
  for (const el of r.data.elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat === undefined || lon === undefined) continue;
    const t = el.tags ?? {};
    const cat = categoryOf(t);
    const facts: [string, string][] = [];
    for (const [k, label] of [
      ["operator", "Operator"],
      ["plant:source", "Energy source"],
      ["plant:output:electricity", "Output"],
      ["voltage", "Voltage"],
      ["iata", "IATA"],
      ["icao", "ICAO"],
      ["start_date", "Opened"],
      ["bridge:structure", "Structure"],
    ] as const)
      if (t[k]) facts.push([label, t[k]]);
    items.push({
      id: `osm-${el.type}-${el.id}`,
      layer: "infra",
      name: t.name ?? t["name:en"] ?? `${INFRA_CATEGORIES[cat]?.label ?? "Feature"} (unnamed)`,
      lat,
      lon,
      description: `${INFRA_CATEGORIES[cat]?.label.replace(/s$/, "") ?? "Infrastructure"} mapped in OpenStreetMap.${t.description ? ` ${t.description}` : ""}`,
      updated: r.data.osm3s?.timestamp_osm_base,
      sourceId: "overpass",
      sourceName: "OpenStreetMap (Overpass API)",
      sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      reliability: "community",
      freshness: "on-demand",
      category: INFRA_CATEGORIES[cat]?.label ?? "Infrastructure",
      facts,
      related: t.wikipedia ? [{ label: "Wikipedia", url: `https://en.wikipedia.org/wiki/${encodeURIComponent(t.wikipedia.replace(/^\w+:/, ""))}` }] : [],
    });
  }
  return { items, fetchedAt: r.fetchedAt, osmBase: r.data.osm3s?.timestamp_osm_base, query };
}
function categoryOf(t: Record<string, string>): string {
  if (t.power === "plant") return "power";
  if (t.power === "substation") return "substation";
  if (t.aeroway === "aerodrome") return "airport";
  if (t.landuse === "port" || t.industrial === "port") return "port";
  if (t.railway === "station") return "rail";
  if (t.man_made === "bridge") return "bridge";
  if (t.waterway === "dam") return "dam";
  if (t.telecom) return "telecom";
  return "power";
}

// ---------- AIS snapshot (server-side; needs AISSTREAM_API_KEY)
export interface Vessel { mmsi: number; name: string; lat: number; lon: number; sog: number | null; cog: number | null; heading: number | null; navStatus: number | null; shipType: number | null; destination: string | null; time: string }
export const SHIP_TYPES: [number, number, string][] = [
  [20, 29, "Wing in ground"], [30, 30, "Fishing"], [31, 32, "Towing"], [33, 33, "Dredging"], [34, 34, "Diving ops"], [35, 35, "Military ops"],
  [40, 49, "High-speed craft"], [50, 50, "Pilot vessel"], [51, 51, "Search and rescue"], [52, 52, "Tug"], [53, 53, "Port tender"], [55, 55, "Law enforcement"], [58, 58, "Medical transport"],
  [60, 69, "Passenger"], [70, 79, "Cargo"], [80, 89, "Tanker"], [90, 99, "Other"],
];
export const shipTypeLabel = (t: number | null) => (t === null ? "Type not yet received" : SHIP_TYPES.find(([a, b]) => t >= a && t <= b)?.[2] ?? `Type ${t}`);
export async function getAisSnapshot(bbox: [number, number, number, number]) {
  const [w, s, e, n] = bbox;
  const r = await fetch(`/api/ais?w=${w.toFixed(3)}&s=${s.toFixed(3)}&e=${e.toFixed(3)}&n=${n.toFixed(3)}`, { headers: serverHeaders() });
  const ct = r.headers.get("content-type") ?? "";
  if (!ct.includes("json")) throw new Error("The AIS snapshot needs the Atelier server (deploy to Vercel or run `npm run dev`).");
  const j = (await r.json()) as { vessels?: Vessel[]; error?: string; seconds?: number; hidden?: number; messages?: number; collectedAt?: number };
  if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as { vessels: Vessel[]; seconds: number; hidden: number; messages: number; collectedAt: number };
}
export function vesselToItem(v: Vessel, collectedAt: number): IntelItem {
  return {
    id: `ais-${v.mmsi}`,
    layer: "vessels",
    name: v.name || `MMSI ${v.mmsi}`,
    lat: v.lat,
    lon: v.lon,
    description: `${shipTypeLabel(v.shipType)} vessel reporting via AIS Class A transponder.${v.destination ? ` Reported destination: ${v.destination} (self-reported by crew, often abbreviated or stale).` : ""}`,
    updated: v.time,
    sourceId: "ais",
    sourceName: "AISStream.io terrestrial AIS",
    sourceUrl: "https://aisstream.io/",
    reliability: "community",
    freshness: "near-real-time",
    category: "Vessel",
    heading: v.heading !== null && v.heading < 360 ? v.heading : v.cog ?? undefined,
    facts: [
      ["MMSI", String(v.mmsi)],
      ["Type", shipTypeLabel(v.shipType)],
      ["Speed over ground", v.sog !== null ? `${v.sog.toFixed(1)} kn` : "—"],
      ["Course", v.cog !== null ? `${Math.round(v.cog)}°` : "—"],
    ],
    related: [{ label: "Snapshot collected", url: "https://aisstream.io/documentation" }],
  };
}
