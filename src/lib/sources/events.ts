// Natural hazards and world events: USGS, NASA EONET, GDACS, NASA FIRMS.
import { fetchSource } from "../net";
import type { IntelItem } from "../types";

// ---------- USGS earthquakes
interface UsgsFeature {
  id: string;
  properties: { mag: number | null; place: string; time: number; updated: number; url: string; tsunami: number; alert: string | null; felt: number | null; sig: number; status: string; type: string; title: string; magType: string };
  geometry: { coordinates: [number, number, number] };
}
export interface Quake {
  id: string;
  mag: number;
  place: string;
  time: number;
  updated: number;
  url: string;
  depth: number;
  lat: number;
  lon: number;
  tsunami: boolean;
  alert: string | null;
  status: string;
  magType: string;
  sig: number;
}
export async function getQuakes(feed = "2.5_day") {
  const url = `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${feed}.geojson`;
  const r = await fetchSource<{ metadata: { generated: number; title: string }; features: UsgsFeature[] }>("usgs", url, { ttl: 60_000 });
  const quakes: Quake[] = r.data.features
    .filter((f) => f.properties.mag !== null)
    .map((f) => ({
      id: f.id,
      mag: f.properties.mag ?? 0,
      place: f.properties.place || f.properties.title,
      time: f.properties.time,
      updated: f.properties.updated,
      url: f.properties.url,
      depth: f.geometry.coordinates[2],
      lon: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      tsunami: f.properties.tsunami === 1,
      alert: f.properties.alert,
      status: f.properties.status,
      magType: f.properties.magType,
      sig: f.properties.sig,
    }));
  return { quakes, generated: r.data.metadata.generated, title: r.data.metadata.title, fetchedAt: r.fetchedAt, url };
}
export function quakeToItem(q: Quake): IntelItem {
  return {
    id: `usgs-${q.id}`,
    layer: "quakes",
    name: `M${q.mag.toFixed(1)} — ${q.place}`,
    lat: q.lat,
    lon: q.lon,
    description: `Earthquake of magnitude ${q.mag.toFixed(1)} (${q.magType}) at ${q.depth.toFixed(1)} km depth. Review status: ${q.status}.${q.tsunami ? " USGS tsunami flag is set — check official tsunami warning centers." : ""}`,
    eventTime: q.time,
    updated: q.updated,
    sourceId: "usgs",
    sourceName: "USGS Earthquake Hazards Program",
    sourceUrl: q.url,
    reliability: "official",
    freshness: "near-real-time",
    severity: Math.min(1, Math.max(0, (q.mag - 2) / 5)),
    category: "Earthquake",
    facts: [
      ["Magnitude", `${q.mag.toFixed(1)} ${q.magType}`],
      ["Depth", `${q.depth.toFixed(1)} km`],
      ["PAGER alert", q.alert ?? "none"],
      ["Significance", String(q.sig)],
    ],
  };
}

// ---------- NASA EONET
interface EonetEvent {
  id: string;
  title: string;
  link: string;
  closed: string | null;
  categories: { id: string; title: string }[];
  sources: { id: string; url: string }[];
  geometry: { date: string; type: "Point" | "Polygon"; coordinates: number[] | number[][][]; magnitudeValue?: number | null; magnitudeUnit?: string | null }[];
}
export async function getEonet(days = 30) {
  const url = `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=${days}`;
  const r = await fetchSource<{ events: EonetEvent[] }>("eonet", url, { ttl: 10 * 60_000 });
  const items: IntelItem[] = [];
  for (const e of r.data.events) {
    const g = e.geometry[e.geometry.length - 1];
    if (!g) continue;
    let lon: number, lat: number;
    if (g.type === "Point") [lon, lat] = g.coordinates as number[];
    else {
      const ring = (g.coordinates as number[][][])[0];
      lon = ring.reduce((s, c) => s + c[0], 0) / ring.length;
      lat = ring.reduce((s, c) => s + c[1], 0) / ring.length;
    }
    const cat = e.categories[0]?.title ?? "Event";
    items.push({
      id: `eonet-${e.id}`,
      layer: "eonet",
      name: e.title,
      lat,
      lon,
      description: `${cat} tracked by NASA EONET. ${e.geometry.length} position update${e.geometry.length === 1 ? "" : "s"} recorded; showing the latest.${g.magnitudeValue ? ` Latest magnitude: ${g.magnitudeValue} ${g.magnitudeUnit ?? ""}.` : ""}`,
      eventTime: g.date,
      updated: g.date,
      sourceId: "eonet",
      sourceName: "NASA EONET",
      sourceUrl: e.sources[0]?.url ?? e.link,
      reliability: "official",
      freshness: "delayed",
      category: cat,
      severity: 0.5,
      related: e.sources.map((s) => ({ label: `Source: ${s.id}`, url: s.url })),
      facts: [
        ["Category", cat],
        ["Status", e.closed ? `closed ${e.closed}` : "open"],
        ["Track points", String(e.geometry.length)],
      ],
    });
  }
  return { items, fetchedAt: r.fetchedAt, url };
}

// ---------- GDACS
interface GdacsFeature {
  geometry: { type: string; coordinates: number[] };
  properties: {
    eventtype: string;
    eventid: number;
    episodeid: number;
    name: string;
    description: string;
    htmldescription?: string;
    alertlevel: "Green" | "Orange" | "Red";
    country: string;
    fromdate: string;
    todate: string;
    datemodified?: string;
    iscurrent?: string;
    url: { report?: string; details?: string; geometry?: string };
    severitydata?: { severity: number; severitytext: string; severityunit: string };
  };
}
const GDACS_TYPES: Record<string, string> = { EQ: "Earthquake", TC: "Tropical cyclone", FL: "Flood", VO: "Volcano", DR: "Drought", WF: "Wildfire", TS: "Tsunami" };
export async function getGdacs() {
  // GDACS SEARCH returns at most 100 events, newest first, so Orange/Red (60 days) and Green (7 days) are
  // fetched separately and only events GDACS still marks as current are kept.
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const base = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL;VO;DR;WF";
  const url = `${base}&alertlevel=Orange;Red&fromDate=${day(60)}&toDate=${day(-1)}`;
  const greenUrl = `${base}&alertlevel=Green&fromDate=${day(7)}&toDate=${day(-1)}`;
  const [r, g] = await Promise.all([
    fetchSource<{ features: GdacsFeature[] }>("gdacs", url, { ttl: 10 * 60_000 }),
    fetchSource<{ features: GdacsFeature[] }>("gdacs", greenUrl, { ttl: 10 * 60_000 }).catch(() => null),
  ]);
  const seen = new Set<string>();
  const features = [...r.data.features, ...(g?.data.features ?? [])].filter((f) => {
    const key = `${f.properties.eventtype}-${f.properties.eventid}`;
    if (String(f.properties.iscurrent) !== "true" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const items: IntelItem[] = features
    .filter((f) => f.geometry?.type === "Point")
    .map((f) => {
      const p = f.properties;
      const type = GDACS_TYPES[p.eventtype] ?? p.eventtype;
      const sev = p.alertlevel === "Red" ? 1 : p.alertlevel === "Orange" ? 0.65 : 0.3;
      return {
        id: `gdacs-${p.eventtype}-${p.eventid}-${p.episodeid}`,
        layer: "gdacs",
        name: p.name || `${type} — ${p.country}`,
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        description: `${p.description || type}. GDACS ${p.alertlevel} alert${p.severitydata?.severitytext ? `: ${p.severitydata.severitytext}` : ""}.`,
        eventTime: p.fromdate,
        updated: p.datemodified ?? p.todate,
        sourceId: "gdacs",
        sourceName: "GDACS",
        sourceUrl: p.url?.report ?? `https://www.gdacs.org/report.aspx?eventtype=${p.eventtype}&eventid=${p.eventid}`,
        reliability: "official",
        freshness: "near-real-time",
        category: type,
        severity: sev,
        facts: [
          ["Alert level", p.alertlevel],
          ["Type", type],
          ["Countries", p.country || "—"],
          ["From", p.fromdate],
          ["To", p.todate],
        ],
      } satisfies IntelItem;
    });
  return { items, fetchedAt: r.fetchedAt, url };
}

// ---------- NASA FIRMS (requires a free MAP_KEY)
export async function getFirms(key: string, bbox: [number, number, number, number], days = 1) {
  const [w, s, e, n] = bbox.map((v) => Math.round(v * 100) / 100);
  const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/VIIRS_SNPP_NRT/${w},${s},${e},${n}/${days}`;
  const r = await fetchSource<string>("firms", url, { as: "text", ttl: 15 * 60_000 });
  const lines = r.data.trim().split("\n");
  const head = lines.shift()?.split(",") ?? [];
  if (!head.includes("latitude")) throw new Error(r.data.slice(0, 160) || "FIRMS returned no data");
  const ix = (k: string) => head.indexOf(k);
  const items: IntelItem[] = lines.slice(0, 3000).map((l, i) => {
    const c = l.split(",");
    const lat = +c[ix("latitude")];
    const lon = +c[ix("longitude")];
    const frp = +c[ix("frp")];
    const t = `${c[ix("acq_date")]} ${c[ix("acq_time")].padStart(4, "0").replace(/(\d\d)(\d\d)/, "$1:$2")} UTC`;
    return {
      id: `firms-${i}-${lat}-${lon}`,
      layer: "firms",
      name: `Thermal anomaly (FRP ${frp} MW)`,
      lat,
      lon,
      description: "Satellite-detected thermal anomaly (VIIRS 375 m). Most are vegetation fires; some are industrial heat sources or volcanoes. Not a confirmed fire report.",
      eventTime: t,
      sourceId: "firms",
      sourceName: "NASA FIRMS (VIIRS S-NPP NRT)",
      sourceUrl: "https://firms.modaps.eosdis.nasa.gov/map/",
      reliability: "official",
      freshness: "near-real-time",
      category: "Thermal anomaly",
      severity: Math.min(1, frp / 100),
      facts: [
        ["Detected", t],
        ["Confidence", c[ix("confidence")]],
        ["Fire radiative power", `${frp} MW`],
        ["Day/Night", c[ix("daynight")] === "D" ? "Day" : "Night"],
      ],
    };
  });
  return { items, fetchedAt: r.fetchedAt };
}
