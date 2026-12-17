// Network layer: timeouts, caching, per-source rate limiting, CORS-proxy fallback,
// and a live registry of every data source's health so the UI never pretends a feed works.
import { useSyncExternalStore } from "react";
import { serverHeaders } from "./settings";

export type SourceStatus = "idle" | "loading" | "ok" | "error" | "needs-key" | "disabled";
export type Freshness = "live" | "near-real-time" | "delayed" | "periodic" | "static-snapshot" | "on-demand";

export interface SourceInfo {
  id: string;
  name: string;
  home: string;
  freshness: Freshness;
  /** What the feed is and its real update cadence, in plain words. */
  note: string;
  license: string;
  keyRequired?: boolean;
}

export interface SourceHealth {
  status: SourceStatus;
  lastOk?: number;
  lastError?: string;
  lastErrorAt?: number;
  latencyMs?: number;
  viaProxy?: boolean;
  requests: number;
}

export const SOURCES: Record<string, SourceInfo> = {
  usgs: { id: "usgs", name: "USGS Earthquake Hazards Program", home: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php", freshness: "near-real-time", note: "GeoJSON summary feeds, regenerated about every minute. Magnitudes and locations can be revised after first publication.", license: "US public domain" },
  eonet: { id: "eonet", name: "NASA EONET v3", home: "https://eonet.gsfc.nasa.gov/", freshness: "delayed", note: "Curated natural events (wildfires, storms, volcanoes, ice). Events appear after curation; can lag hours to days.", license: "NASA open data" },
  gdacs: { id: "gdacs", name: "GDACS (UN / EC JRC)", home: "https://www.gdacs.org/", freshness: "near-real-time", note: "Global Disaster Alert and Coordination System alerts for earthquakes, cyclones, floods, volcanoes, droughts and wildfires.", license: "Free with attribution" },
  nws: { id: "nws", name: "US National Weather Service", home: "https://www.weather.gov/documentation/services-web-api", freshness: "live", note: "Active watches, warnings and advisories. United States and territories only.", license: "US public domain" },
  openmeteo: { id: "openmeteo", name: "Open-Meteo", home: "https://open-meteo.com/", freshness: "near-real-time", note: "Model-based current conditions and forecasts (not station observations). Current values update every 15 minutes.", license: "CC BY 4.0, free for non-commercial use" },
  rainviewer: { id: "rainviewer", name: "RainViewer radar", home: "https://www.rainviewer.com/api.html", freshness: "near-real-time", note: "Composite precipitation radar mosaic, 10-minute frames. Coverage only where ground radar exists.", license: "Free with attribution" },
  gibs: { id: "gibs", name: "NASA GIBS imagery", home: "https://nasa-gibs.github.io/gibs-api-docs/", freshness: "delayed", note: "Daily satellite imagery tiles. Today's mosaic is incomplete until late UTC, so the app shows yesterday's by default.", license: "NASA open data" },
  gdelt: { id: "gdelt", name: "GDELT DOC 2.0 API", home: "https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/", freshness: "near-real-time", note: "Machine-monitored worldwide online news, updated every 15 minutes. Article-level metadata only; GDELT does not verify reporting. Max one request per 5 seconds.", license: "Free, attribution requested" },
  gdeltgeo: { id: "gdeltgeo", name: "GDELT news coverage by country", home: "https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/", freshness: "near-real-time", note: "GDELT retired its GEO 2.0 API, so the news map groups matching DOC 2.0 articles by the country where they were published, pinned at that country's centre.", license: "Free, attribution requested" },
  opensky: { id: "opensky", name: "OpenSky Network", home: "https://opensky-network.org/", freshness: "near-real-time", note: "Crowdsourced ADS-B state vectors. Anonymous access is rate-limited (about 400 credits/day) and positions can be 10+ seconds old.", license: "Non-commercial research use" },
  adsblol: { id: "adsblol", name: "adsb.lol", home: "https://api.adsb.lol/docs", freshness: "near-real-time", note: "Community ADS-B aggregator, unfiltered open data. Route lookups come from a community database and can be wrong.", license: "ODbL 1.0" },
  overpass: { id: "overpass", name: "OpenStreetMap Overpass API", home: "https://wiki.openstreetmap.org/wiki/Overpass_API", freshness: "on-demand", note: "Volunteer-mapped OpenStreetMap features queried live. Completeness varies by region.", license: "ODbL 1.0, © OpenStreetMap contributors" },
  nominatim: { id: "nominatim", name: "Nominatim geocoder", home: "https://nominatim.org/", freshness: "on-demand", note: "OpenStreetMap place search. Limited to one search per second.", license: "ODbL 1.0, © OpenStreetMap contributors" },
  restcountries: { id: "restcountries", name: "Open country dataset (mledoze/countries)", home: "https://github.com/mledoze/countries", freshness: "periodic", note: "Open reference data (names, capitals, borders, languages, currencies) with World Bank population. Replaces REST Countries, which now requires an account key.", license: "ODbL 1.0" },
  worldbank: { id: "worldbank", name: "World Bank Open Data", home: "https://data.worldbank.org/", freshness: "periodic", note: "Official annual indicators. Latest values are usually 1 to 3 years old.", license: "CC BY 4.0" },
  wikidata: { id: "wikidata", name: "Wikidata Query Service", home: "https://query.wikidata.org/", freshness: "periodic", note: "Community-edited structured data (government form, memberships). Check claims against primary sources.", license: "CC0" },
  wikipedia: { id: "wikipedia", name: "Wikipedia REST API", home: "https://en.wikipedia.org/api/rest_v1/", freshness: "periodic", note: "Article summaries. Encyclopedic, community-edited.", license: "CC BY-SA 4.0" },
  firms: { id: "firms", name: "NASA FIRMS", home: "https://firms.modaps.eosdis.nasa.gov/api/", freshness: "near-real-time", note: "Satellite thermal anomaly / active fire detections (VIIRS). Needs a free MAP_KEY.", license: "NASA open data", keyRequired: true },
  ais: { id: "ais", name: "AISStream.io (via server)", home: "https://aisstream.io/", freshness: "live", note: "Terrestrial AIS snapshot collected for a few seconds by the server. Needs AISSTREAM_API_KEY on the server.", license: "Free tier, see aisstream.io terms", keyRequired: true },
  rdap: { id: "rdap", name: "RDAP (rdap.org bootstrap)", home: "https://about.rdap.org/", freshness: "on-demand", note: "Official registry registration data. Personal contact data is redacted by most registries and is not shown here.", license: "Registry terms" },
  dns: { id: "dns", name: "Google Public DNS-over-HTTPS", home: "https://developers.google.com/speed/public-dns/docs/doh/json", freshness: "on-demand", note: "Live DNS resolution as seen by Google Public DNS.", license: "Free service" },
  wayback: { id: "wayback", name: "Internet Archive Wayback API", home: "https://archive.org/help/wayback_api.php", freshness: "on-demand", note: "Closest archived snapshot of a URL.", license: "Free service" },
  cameras511: { id: "cameras511", name: "State DOT traffic cameras", home: "https://www.511pa.com/cctv", freshness: "live", note: "Official public road cameras from state DOTs in 45+ states and New York City. Snapshots refresh every 1 to 10 minutes; live video where the agency publishes an open stream.", license: "Public DOT feeds; see each agency's terms" },
  caltrans: { id: "caltrans", name: "Caltrans CCTV", home: "https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm", freshness: "live", note: "California DOT camera snapshots (every few minutes) and public live video streams where Caltrans provides them.", license: "Public Caltrans data" },
  celestrak: { id: "celestrak", name: "CelesTrak (NORAD GP data)", home: "https://celestrak.org/NORAD/elements/", freshness: "near-real-time", note: "Orbital elements for tracked satellites, updated every few hours. Positions are computed in your browser with SGP4, accurate to a few km.", license: "Free public data" },
  bundled: { id: "bundled", name: "Bundled reference datasets", home: "/data/manifest.json", freshness: "static-snapshot", note: "Natural Earth, OurAirports and shipping-lane files shipped with the app (snapshot dated in Settings).", license: "Public domain / CC BY 4.0" },
  ai: { id: "ai", name: "Atelier AI", home: "/api/intel", freshness: "on-demand", note: "Language model used for summaries and analysis. Output is AI-generated analysis, never a source.", license: "Provider terms" },
};

// ---------- health registry (tiny external store)
const health: Record<string, SourceHealth> = {};
const listeners = new Set<() => void>();
let version = 0;
function bump() {
  version++;
  listeners.forEach((l) => l());
}
export function setHealth(id: string, patch: Partial<SourceHealth>) {
  const prev = health[id] ?? { status: "idle", requests: 0 };
  health[id] = { ...prev, ...patch };
  bump();
}
export function getHealth(id: string): SourceHealth {
  return health[id] ?? { status: "idle", requests: 0 };
}
export function useHealth(): Record<string, SourceHealth> {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
  return health;
}

// ---------- server proxy detection (present when deployed on Vercel or running `npm run dev`)
let proxyAvailable: boolean | null = null;
let proxyProbe: Promise<boolean> | null = null;
export interface ServerStatus {
  ok: boolean;
  tokenRequired?: boolean;
  ai?: { configured: boolean; provider: string; models: string[] };
  ais?: { configured: boolean };
  firms?: { configured: boolean };
}
let serverStatus: ServerStatus = { ok: false };
export function getServerStatus() {
  return serverStatus;
}
export function hasProxy(): Promise<boolean> {
  if (proxyAvailable !== null) return Promise.resolve(proxyAvailable);
  proxyProbe ??= fetch("/api/health", { headers: { accept: "application/json" } })
    .then(async (r) => {
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return false;
      serverStatus = { ok: true, ...(await r.json()) };
      return true;
    })
    .catch(() => false)
    .then((ok) => {
      proxyAvailable = ok;
      bump();
      return ok;
    });
  return proxyProbe;
}

// ---------- caching + rate limiting
type CacheEntry = { at: number; data: unknown };
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const lastCall: Record<string, number> = {};
const MIN_INTERVAL: Record<string, number> = { gdelt: 5200, gdeltgeo: 5200, nominatim: 1100, overpass: 1500 };
const queue: Record<string, Promise<void>> = {};

async function throttle(source: string) {
  const gap = MIN_INTERVAL[source];
  if (!gap) return;
  const prev = queue[source] ?? Promise.resolve();
  let release!: () => void;
  queue[source] = new Promise((r) => (release = r));
  await prev;
  const wait = (lastCall[source] ?? 0) + gap - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall[source] = Date.now();
  release();
}

export class FetchError extends Error {
  constructor(
    message: string,
    public kind: "network" | "http" | "timeout" | "parse" | "blocked",
    public status?: number,
  ) {
    super(message);
  }
}

export interface FetchOpts {
  ttl?: number; // ms; 0 = no cache
  timeout?: number;
  init?: RequestInit;
  as?: "json" | "text";
  /** Try the server-side proxy when the browser can't reach the source (CORS / network). */
  proxy?: boolean;
  /** Always use the server-side proxy (sources known not to allow browsers). */
  proxyOnly?: boolean;
}

export interface Fetched<T> {
  data: T;
  fetchedAt: number;
  source: string;
  url: string;
  viaProxy: boolean;
  cached: boolean;
}

async function rawFetch(url: string, init: RequestInit | undefined, timeout: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new FetchError(`Timed out after ${Math.round(timeout / 1000)}s`, "timeout");
    throw new FetchError("Network or CORS error — the browser could not reach the source", "network");
  } finally {
    clearTimeout(t);
  }
}

export async function fetchSource<T = unknown>(source: string, url: string, opts: FetchOpts = {}): Promise<Fetched<T>> {
  const { ttl = 5 * 60_000, timeout = 20_000, init, as = "json", proxy = true, proxyOnly = false } = opts;
  const key = `${source}|${init?.method ?? "GET"}|${url}|${typeof init?.body === "string" ? init.body : ""}`;
  const hit = cache.get(key);
  if (ttl > 0 && hit && Date.now() - hit.at < ttl) {
    return { ...(hit.data as Fetched<T>), cached: true };
  }
  if (inflight.has(key)) return inflight.get(key) as Promise<Fetched<T>>;

  const run = (async () => {
    setHealth(source, { status: "loading", requests: getHealth(source).requests + 1 });
    const started = performance.now();
    let viaProxy = false;
    try {
      await throttle(source);
      let res: Response;
      const proxied = () => {
        viaProxy = true;
        return rawFetch(`/api/data?url=${encodeURIComponent(url)}`, { ...init, headers: serverHeaders((init?.headers as Record<string, string>) ?? {}) }, timeout + 5000);
      };
      if (proxyOnly) {
        if (!(await hasProxy())) throw new FetchError("This source needs the Atelier server proxy (deploy to Vercel or run `npm run dev`)", "blocked");
        res = await proxied();
      } else {
        try {
          res = await rawFetch(url, init, timeout);
        } catch (e) {
          if (proxy && e instanceof FetchError && e.kind === "network" && (await hasProxy())) res = await proxied();
          else throw e;
        }
      }
      if (!res.ok) {
        let detail = "";
        try {
          detail = (await res.text()).slice(0, 160).replace(/<[^>]+>/g, " ").trim();
        } catch {
          /* ignore */
        }
        throw new FetchError(`HTTP ${res.status}${detail ? ` — ${detail}` : ""}`, "http", res.status);
      }
      let data: T;
      const text = await res.text();
      if (as === "text") data = text as T;
      else {
        try {
          data = JSON.parse(text) as T;
        } catch {
          throw new FetchError(`Unexpected response (not JSON): ${text.slice(0, 120)}`, "parse");
        }
      }
      const out: Fetched<T> = { data, fetchedAt: Date.now(), source, url, viaProxy, cached: false };
      if (ttl > 0) cache.set(key, { at: Date.now(), data: out });
      setHealth(source, { status: "ok", lastOk: Date.now(), latencyMs: Math.round(performance.now() - started), viaProxy });
      return out;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setHealth(source, { status: "error", lastError: msg, lastErrorAt: Date.now() });
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, run);
  return run;
}

export function clearCache() {
  cache.clear();
}

// ---------- small formatting helpers shared by the app
export function ago(t: number | string | undefined | null): string {
  if (t === undefined || t === null || t === "") return "unknown";
  const ms = typeof t === "number" ? t : Date.parse(t);
  if (!Number.isFinite(ms)) return "unknown";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 0) return "in the future";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export function fmtTime(t: number | string | undefined | null): string {
  if (t === undefined || t === null || t === "") return "—";
  const d = new Date(typeof t === "number" ? t : Date.parse(t));
  if (Number.isNaN(d.getTime())) return String(t);
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}
export function fmtNum(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}
export function fmtCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
export function hostOf(url?: string) {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}
