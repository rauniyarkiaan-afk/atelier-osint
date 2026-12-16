// Aviation: bundled OurAirports database, live ADS-B (OpenSky or adsb.lol), community route lookup.
//
// Privacy policy (enforced here, not configurable): only aircraft broadcasting an airline-format
// callsign (ICAO airline designator + flight number, e.g. "BAW123") are shown. General-aviation
// and private aircraft are counted but never plotted, and no owner/registration lookup exists.
import { fetchSource } from "../net";
import type { IntelItem } from "../types";

export interface Airport {
  ident: string;
  type: "large" | "medium" | "small";
  name: string;
  lat: number;
  lon: number;
  elev: number | null;
  country: string;
  region: string;
  city: string;
  sched: boolean;
  icao: string;
  iata: string;
  home: string;
  wiki: string;
}
let airportsPromise: Promise<Airport[]> | null = null;
export function loadAirports(): Promise<Airport[]> {
  airportsPromise ??= fetchSource<{ cols: string[]; data: (string | number | null)[][] }>("bundled", "/data/airports.json", { ttl: 0, proxy: false }).then((r) =>
    r.data.data.map((d) => ({
      ident: d[0] as string,
      type: d[1] as Airport["type"],
      name: d[2] as string,
      lat: d[3] as number,
      lon: d[4] as number,
      elev: d[5] as number | null,
      country: d[6] as string,
      region: d[7] as string,
      city: d[8] as string,
      sched: d[9] === 1,
      icao: d[10] as string,
      iata: d[11] as string,
      home: d[12] as string,
      wiki: d[13] as string,
    })),
  );
  airportsPromise.catch(() => (airportsPromise = null));
  return airportsPromise;
}
export function airportToItem(a: Airport): IntelItem {
  const related = [{ label: "OurAirports record", url: `https://ourairports.com/airports/${a.ident}/` }];
  if (a.wiki) related.push({ label: "Wikipedia", url: a.wiki });
  if (a.home) related.push({ label: "Official website", url: a.home });
  return {
    id: `apt-${a.ident}`,
    layer: "airports",
    name: `${a.name}${a.iata ? ` (${a.iata})` : ""}`,
    lat: a.lat,
    lon: a.lon,
    description: `${a.type[0].toUpperCase() + a.type.slice(1)} airport serving ${a.city || "—"}, ${a.country}.${a.sched ? " Has scheduled commercial service." : ""}`,
    sourceId: "bundled",
    sourceName: "OurAirports (public domain)",
    sourceUrl: `https://ourairports.com/airports/${a.ident}/`,
    reliability: "authoritative-dataset",
    freshness: "static-snapshot",
    category: "Airport",
    related,
    facts: [
      ["ICAO / IATA", `${a.icao || "—"} / ${a.iata || "—"}`],
      ["Elevation", a.elev !== null ? `${a.elev} ft` : "—"],
      ["Region", a.region],
      ["Scheduled service", a.sched ? "yes" : "no"],
    ],
  };
}

export interface Flight {
  icao24: string;
  callsign: string;
  originCountry: string;
  lat: number;
  lon: number;
  altM: number | null;
  speedKmh: number | null;
  track: number | null;
  vRate: number | null;
  onGround: boolean;
  lastContact: number; // ms
  typeCode?: string;
}
const AIRLINE_CALLSIGN = /^[A-Z]{3}\d[0-9A-Z]{0,3}$/;
export const isAirlineCallsign = (c: string) => AIRLINE_CALLSIGN.test(c.trim().toUpperCase());

export interface FlightSnapshot {
  flights: Flight[];
  hidden: number;
  total: number;
  provider: "opensky" | "adsblol";
  fetchedAt: number;
  dataTime: number;
  url: string;
}

/** bbox = [west, south, east, north] */
export async function getFlights(provider: "opensky" | "adsblol", bbox: [number, number, number, number]): Promise<FlightSnapshot> {
  let all: Flight[] = [];
  let url: string;
  let fetchedAt: number;
  let dataTime: number;
  if (provider === "opensky") {
    const [w, s, e, n] = bbox;
    url = `https://opensky-network.org/api/states/all?lamin=${s.toFixed(2)}&lomin=${w.toFixed(2)}&lamax=${n.toFixed(2)}&lomax=${e.toFixed(2)}`;
    const r = await fetchSource<{ time: number; states: (string | number | boolean | null)[][] | null }>("opensky", url, { ttl: 20_000, timeout: 25_000 });
    fetchedAt = r.fetchedAt;
    dataTime = r.data.time * 1000;
    all = (r.data.states ?? [])
      .filter((s) => s[5] !== null && s[6] !== null)
      .map((s) => ({
        icao24: String(s[0]),
        callsign: String(s[1] ?? "").trim(),
        originCountry: String(s[2] ?? ""),
        lon: s[5] as number,
        lat: s[6] as number,
        altM: (s[7] as number | null) ?? (s[13] as number | null),
        onGround: Boolean(s[8]),
        speedKmh: s[9] !== null ? (s[9] as number) * 3.6 : null,
        track: s[10] as number | null,
        vRate: s[11] as number | null,
        lastContact: ((s[4] as number) ?? r.data.time) * 1000,
      }));
  } else {
    const [w, s, e, n] = bbox;
    const lat = (s + n) / 2;
    const lon = (w + e) / 2;
    const distNm = Math.min(250, Math.max(25, Math.round((Math.max(n - s, (e - w) * Math.cos((lat * Math.PI) / 180)) * 60) / 2)));
    url = `https://api.adsb.lol/v2/lat/${lat.toFixed(3)}/lon/${lon.toFixed(3)}/dist/${distNm}`;
    type A = { hex: string; flight?: string; lat?: number; lon?: number; alt_baro?: number | "ground"; gs?: number; track?: number; baro_rate?: number; seen_pos?: number; t?: string };
    const r = await fetchSource<{ ac: A[]; now: number }>("adsblol", url, { ttl: 20_000, timeout: 25_000 });
    fetchedAt = r.fetchedAt;
    dataTime = r.data.now;
    all = (r.data.ac ?? [])
      .filter((a) => typeof a.lat === "number" && typeof a.lon === "number")
      .map((a) => ({
        icao24: a.hex,
        callsign: (a.flight ?? "").trim(),
        originCountry: "",
        lat: a.lat!,
        lon: a.lon!,
        altM: typeof a.alt_baro === "number" ? a.alt_baro * 0.3048 : null,
        onGround: a.alt_baro === "ground",
        speedKmh: a.gs !== undefined ? a.gs * 1.852 : null,
        track: a.track ?? null,
        vRate: a.baro_rate !== undefined ? a.baro_rate * 0.00508 : null,
        lastContact: r.data.now - (a.seen_pos ?? 0) * 1000,
        typeCode: a.t,
      }));
  }
  const flights = all.filter((f) => isAirlineCallsign(f.callsign));
  return { flights, hidden: all.length - flights.length, total: all.length, provider, fetchedAt, dataTime, url };
}

export function flightToItem(f: Flight, snap: FlightSnapshot): IntelItem {
  const src = snap.provider === "opensky" ? { name: "OpenSky Network", id: "opensky" } : { name: "adsb.lol", id: "adsblol" };
  return {
    id: `fl-${f.icao24}`,
    layer: "flights",
    name: `Flight ${f.callsign}`,
    lat: f.lat,
    lon: f.lon,
    description: `Airline flight ${f.callsign}${f.onGround ? " on the ground" : ""}. Position from crowdsourced ADS-B receivers; last contact ${Math.max(0, Math.round((snap.dataTime - f.lastContact) / 1000))} s before the snapshot.`,
    updated: f.lastContact,
    sourceId: src.id,
    sourceName: src.name,
    sourceUrl: snap.provider === "opensky" ? "https://opensky-network.org/network/explorer" : "https://adsb.lol/",
    reliability: "community",
    freshness: "near-real-time",
    category: "Flight",
    heading: f.track ?? undefined,
    facts: [
      ["Callsign", f.callsign],
      ["Altitude", f.altM !== null ? `${Math.round(f.altM).toLocaleString()} m` : "—"],
      ["Ground speed", f.speedKmh !== null ? `${Math.round(f.speedKmh)} km/h` : "—"],
      ["Heading", f.track !== null ? `${Math.round(f.track)}°` : "—"],
      ...(f.typeCode ? ([["Aircraft type", f.typeCode]] as [string, string][]) : []),
      ...(f.originCountry ? ([["Registration country", f.originCountry]] as [string, string][]) : []),
    ],
    related: [{ label: "Search flight number (FlightAware)", url: `https://www.flightaware.com/live/flight/${encodeURIComponent(f.callsign)}` }],
  };
}

export interface RouteInfo {
  callsign: string;
  codes: string;
  plausible: boolean | null;
  airports: { code: string; name: string; lat: number; lon: number }[];
}
/** Community route database (adsb.lol). Routes are inferred from schedules and can be wrong. */
export async function lookupRoute(f: Flight): Promise<RouteInfo | null> {
  const url = "https://api.adsb.lol/api/0/routeset";
  type R = { callsign: string; _airport_codes_iata?: string; airport_codes?: string; plausible?: boolean | number; _airports?: { iata?: string; icao?: string; name?: string; lat: number; lon: number }[] };
  const r = await fetchSource<R[]>("adsblol", url, {
    ttl: 60 * 60_000,
    init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planes: [{ callsign: f.callsign, lat: f.lat, lng: f.lon }] }) },
  });
  const row = r.data?.[0];
  if (!row || (!row._airport_codes_iata && !row.airport_codes) || (row._airport_codes_iata ?? row.airport_codes) === "unknown") return null;
  let airports = (row._airports ?? []).map((a) => ({ code: a.iata || a.icao || "", name: a.name ?? "", lat: a.lat, lon: a.lon }));
  if (!airports.length) {
    const all = await loadAirports();
    const codes = (row.airport_codes ?? row._airport_codes_iata ?? "").split("-");
    airports = codes
      .map((c) => all.find((a) => a.icao === c || a.iata === c))
      .filter(Boolean)
      .map((a) => ({ code: a!.iata || a!.icao, name: a!.name, lat: a!.lat, lon: a!.lon }));
  }
  return { callsign: row.callsign, codes: row._airport_codes_iata ?? row.airport_codes ?? "", plausible: row.plausible === undefined ? null : Boolean(row.plausible), airports };
}

/** Great-circle path between two points as [lat, lon] pairs, for drawing routes. */
export function greatCircle(a: { lat: number; lon: number }, b: { lat: number; lon: number }, n = 64): [number, number][] {
  const toR = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [a.lat * toR, a.lon * toR, b.lat * toR, b.lon * toR];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  if (d === 0) return [[a.lat, a.lon]];
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    out.push([Math.atan2(z, Math.sqrt(x * x + y * y)) / toR, Math.atan2(y, x) / toR]);
  }
  // unwrap longitudes so the line doesn't jump across the antimeridian
  for (let i = 1; i < out.length; i++) {
    while (out[i][1] - out[i - 1][1] > 180) out[i][1] -= 360;
    while (out[i][1] - out[i - 1][1] < -180) out[i][1] += 360;
  }
  return out;
}

/** Wide-area flights: several adsb.lol circles (≈250 NM each) tiled over the view, nearest to its centre first.
 *  adsb.lol has no worldwide endpoint and OpenSky refuses anonymous cloud requests, so coverage is "around the map centre". */
export async function getFlightsArea(bbox: [number, number, number, number], maxQueries = 9): Promise<FlightSnapshot & { circles: number }> {
  const [w, s, e, n] = bbox;
  const cLat = (s + n) / 2;
  const cLon = (w + e) / 2;
  const pts: [number, number][] = [];
  const step = 7;
  for (let lat = Math.max(-80, s + step / 2); lat <= Math.min(80, n); lat += step) {
    const lonStep = step / Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    for (let lon = w + lonStep / 2; lon <= e; lon += lonStep) pts.push([lat, ((((lon + 180) % 360) + 360) % 360) - 180]);
  }
  if (!pts.length) pts.push([cLat, cLon]);
  pts.sort((a, b) => Math.hypot(a[0] - cLat, a[1] - cLon) - Math.hypot(b[0] - cLat, b[1] - cLon));
  const chosen = pts.slice(0, maxQueries);
  const res = await Promise.allSettled(chosen.map(([lat, lon]) => getFlights("adsblol", [lon - 3.6, lat - 3.6, lon + 3.6, lat + 3.6])));
  const ok = res.filter((r): r is PromiseFulfilledResult<FlightSnapshot> => r.status === "fulfilled").map((r) => r.value);
  if (!ok.length) throw new Error((res[0] as PromiseRejectedResult).reason?.message ?? "adsb.lol unavailable");
  const byId = new Map<string, Flight>();
  let hidden = 0;
  for (const snap of ok) {
    hidden += snap.hidden;
    for (const f of snap.flights) byId.set(f.icao24, f);
  }
  const flights = [...byId.values()];
  return { flights, hidden, total: flights.length + hidden, provider: "adsblol", fetchedAt: Math.max(...ok.map((o) => o.fetchedAt)), dataTime: Math.max(...ok.map((o) => o.dataTime)), url: ok[0].url, circles: ok.length };
}
