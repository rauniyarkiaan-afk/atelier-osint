// Satellites: CelesTrak GP (OMM JSON) + SGP4 propagation in a web worker.
import { setHealth, getHealth } from "../net";
import type { IntelItem } from "../types";

export interface Omm {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  NORAD_CAT_ID: number;
  EPOCH: string;
  MEAN_MOTION: number;
  ECCENTRICITY: number;
  INCLINATION: number;
  [k: string]: unknown;
}
export const SAT_GROUPS: { id: string; label: string }[] = [
  { id: "active", label: "All active satellites" },
  { id: "stations", label: "Space stations" },
  { id: "visual", label: "Brightest (naked-eye)" },
  { id: "starlink", label: "Starlink" },
  { id: "gps-ops", label: "GPS" },
  { id: "weather", label: "Weather" },
  { id: "resource", label: "Earth observation" },
  { id: "geo", label: "Geostationary" },
];

export const SAT_CLASSES: { id: string; label: string; color: string; test: (n: string) => boolean }[] = [
  { id: "station", label: "Space stations", color: "#fde047", test: (n) => /\b(ISS|ZARYA|TIANGONG|CSS|TIANHE|WENTIAN|MENGTIAN)\b/.test(n) },
  { id: "starlink", label: "Starlink", color: "#a78bfa", test: (n) => n.startsWith("STARLINK") },
  { id: "oneweb", label: "OneWeb / Kuiper", color: "#c084fc", test: (n) => n.startsWith("ONEWEB") || n.startsWith("KUIPER") },
  { id: "nav", label: "Navigation (GPS, Galileo, GLONASS, BeiDou)", color: "#34d399", test: (n) => /^(GPS|NAVSTAR|GALILEO|GSAT0|COSMOS 2[45]\d\d|BEIDOU|GLONASS|QZS|IRNSS)/.test(n) },
  { id: "weather", label: "Weather", color: "#38bdf8", test: (n) => /^(NOAA|GOES|METEOR|METOP|FENGYUN|FY-|HIMAWARI|METEOSAT|JPSS|SUOMI|DMSP)/.test(n) },
  { id: "other", label: "Other", color: "#e2e8f0", test: () => true },
];
export const satClass = (name: string) => SAT_CLASSES.find((c) => c.test(name))!;

const CACHE = "atelier-osint-celestrak-v1";
/** Downloads a CelesTrak group, reusing a copy younger than 2 hours (CelesTrak asks clients not to re-download more often). */
export async function loadSatGroup(group: string): Promise<{ omm: Omm[]; fetchedAt: number; url: string }> {
  const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=json`;
  setHealth("celestrak", { status: "loading", requests: getHealth("celestrak").requests + 1 });
  try {
    let cached: Response | undefined;
    try {
      const c = await caches.open(CACHE);
      cached = await c.match(url);
      const at = Number(cached?.headers.get("x-fetched-at") ?? 0);
      if (cached && Date.now() - at < 2 * 3600_000) {
        const omm = (await cached.json()) as Omm[];
        setHealth("celestrak", { status: "ok", lastOk: Date.now() });
        return { omm, fetchedAt: at, url };
      }
    } catch {
      /* Cache Storage unavailable; fall through to network */
    }
    let res: Response;
    try {
      res = await fetch(url);
    } catch {
      res = await fetch(`/api/data?url=${encodeURIComponent(url)}`);
    }
    const text = await res.text();
    if (!res.ok || !text.trim().startsWith("[")) {
      if (cached) {
        const omm = (await cached.json()) as Omm[];
        setHealth("celestrak", { status: "ok", lastOk: Date.now(), lastError: "Using cached copy: " + text.slice(0, 80) });
        return { omm, fetchedAt: Number(cached.headers.get("x-fetched-at") ?? 0), url };
      }
      throw new Error(`CelesTrak: ${text.slice(0, 160) || `HTTP ${res.status}`}`);
    }
    const now = Date.now();
    try {
      const c = await caches.open(CACHE);
      await c.put(url, new Response(text, { headers: { "content-type": "application/json", "x-fetched-at": String(now) } }));
    } catch {
      /* ignore */
    }
    setHealth("celestrak", { status: "ok", lastOk: now });
    return { omm: JSON.parse(text) as Omm[], fetchedAt: now, url };
  } catch (e) {
    setHealth("celestrak", { status: "error", lastError: (e as Error).message, lastErrorAt: Date.now() });
    throw e;
  }
}

/** Thin wrapper around the propagation worker. */
export class SatTracker {
  private worker: Worker;
  private onPositions: (p: Float32Array, time: number) => void;
  private trackResolvers = new Map<number, (pts: [number, number][]) => void>();
  constructor(onPositions: (p: Float32Array, time: number) => void) {
    this.onPositions = onPositions;
    this.worker = new Worker(new URL("../../workers/sat.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "positions") this.onPositions(m.data as Float32Array, m.time);
      if (m.type === "track") this.trackResolvers.get(m.index)?.(m.points);
    };
  }
  load(omm: Omm[]) {
    this.worker.postMessage({ type: "load", omm });
  }
  tick(time = Date.now()) {
    this.worker.postMessage({ type: "tick", time });
  }
  track(index: number, minutes = 100): Promise<[number, number][]> {
    return new Promise((res) => {
      this.trackResolvers.set(index, res);
      this.worker.postMessage({ type: "track", index, time: Date.now(), minutes });
    });
  }
  dispose() {
    this.worker.terminate();
  }
}

export function satToItem(o: Omm, index: number, lat: number, lon: number, altKm: number, fetchedAt: number): IntelItem {
  const periodMin = 1440 / o.MEAN_MOTION;
  const cls = satClass(o.OBJECT_NAME);
  return {
    id: `sat-${o.NORAD_CAT_ID}`,
    layer: "satellites",
    name: o.OBJECT_NAME,
    lat,
    lon,
    description: `${cls.label === "Other" ? "Satellite" : cls.label} in orbit at about ${Math.round(altKm).toLocaleString()} km. Position computed now from CelesTrak orbital elements (epoch ${o.EPOCH.slice(0, 16).replace("T", " ")} UTC); accuracy degrades a few km per day after epoch.`,
    updated: fetchedAt,
    sourceId: "celestrak",
    sourceName: "CelesTrak / NORAD (computed position)",
    sourceUrl: `https://celestrak.org/satcat/table-satcat.php?CATNR=${o.NORAD_CAT_ID}`,
    reliability: "authoritative-dataset",
    freshness: "near-real-time",
    category: "Satellite",
    facts: [
      ["NORAD ID", String(o.NORAD_CAT_ID)],
      ["International designator", o.OBJECT_ID],
      ["Altitude", `${Math.round(altKm).toLocaleString()} km`],
      ["Orbital period", `${periodMin.toFixed(1)} min`],
      ["Inclination", `${o.INCLINATION.toFixed(1)}°`],
      ["Class", cls.label],
    ],
    related: [
      { label: "CelesTrak orbit data", url: `https://celestrak.org/NORAD/elements/gp.php?CATNR=${o.NORAD_CAT_ID}&FORMAT=tle` },
      { label: "N2YO live tracking page", url: `https://www.n2yo.com/satellite/?s=${o.NORAD_CAT_ID}` },
    ],
    satIndex: index,
  };
}
