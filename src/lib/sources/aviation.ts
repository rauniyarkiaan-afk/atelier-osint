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
  /** airline, private (general aviation / business), military, rotorcraft, other */
  cls: FlightClass;
  registration?: string;
  typeDesc?: string;
  year?: string;
  altGeomM?: number | null;
  squawk?: string;
  emergency?: string;
  category?: string;
  ias?: number;
  tas?: number;
  mach?: number;
  navAltM?: number;
  navHeading?: number;
  messages?: number;
  rssi?: number;
}
export type FlightClass = "airline" | "private" | "military" | "rotorcraft" | "other";
export const FLIGHT_CLASS: Record<FlightClass, { label: string; color: string }> = {
  airline: { label: "Commercial (airline)", color: "#f8fafc" },
  private: { label: "Private / general aviation", color: "#fbbf24" },
  military: { label: "Military / government", color: "#f87171" },
  rotorcraft: { label: "Helicopter", color: "#4ade80" },
  other: { label: "Other / unidentified", color: "#93c5fd" },
};
const ADSB_CATEGORY: Record<string, string> = {
  A1: "Light (< 7 t)", A2: "Small (7–34 t)", A3: "Large (34–136 t)", A4: "High-vortex large (B757)", A5: "Heavy (> 136 t)", A6: "High performance", A7: "Rotorcraft",
  B1: "Glider / sailplane", B2: "Lighter-than-air", B3: "Parachutist", B4: "Ultralight", B6: "Drone (UAV)", B7: "Space vehicle", C1: "Emergency surface vehicle", C2: "Service surface vehicle", C3: "Ground obstruction",
};
function classify(callsign: string, cat?: string, military?: boolean): FlightClass {
  if (military) return "military";
  if (cat === "A7") return "rotorcraft";
  if (isAirlineCallsign(callsign)) return "airline";
  if (callsign || cat) return "private";
  return "other";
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
  let optedOut = 0;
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
        squawk: (s[14] as string | null) ?? undefined,
        cls: classify(String(s[1] ?? "").trim()),
      }));
  } else {
    const [w, s, e, n] = bbox;
    const lat = (s + n) / 2;
    const lon = (w + e) / 2;
    const distNm = Math.min(250, Math.max(25, Math.round((Math.max(n - s, (e - w) * Math.cos((lat * Math.PI) / 180)) * 60) / 2)));
    url = `https://api.adsb.lol/v2/lat/${lat.toFixed(3)}/lon/${lon.toFixed(3)}/dist/${distNm}`;
    type A = { hex: string; flight?: string; lat?: number; lon?: number; alt_baro?: number | "ground"; alt_geom?: number; gs?: number; track?: number; true_heading?: number; baro_rate?: number; geom_rate?: number; seen_pos?: number; t?: string; r?: string; desc?: string; year?: string; dbFlags?: number; squawk?: string; emergency?: string; category?: string; ias?: number; tas?: number; mach?: number; nav_altitude_mcp?: number; nav_heading?: number; messages?: number; rssi?: number };
    const r = await fetchSource<{ ac: A[]; now: number }>("adsblol", url, { ttl: 20_000, timeout: 25_000 });
    fetchedAt = r.fetchedAt;
    dataTime = r.data.now;
    // dbFlags: 1 military, 4 PIA, 8 LADD. Owners who opted out of public display (PIA/LADD) are left out, as FlightAware does.
    optedOut = (r.data.ac ?? []).filter((a) => ((a.dbFlags ?? 0) & 12) !== 0).length;
    all = (r.data.ac ?? [])
      .filter((a) => typeof a.lat === "number" && typeof a.lon === "number" && ((a.dbFlags ?? 0) & 12) === 0)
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
        registration: a.r,
        typeDesc: a.desc,
        year: a.year,
        altGeomM: typeof a.alt_geom === "number" ? a.alt_geom * 0.3048 : null,
        squawk: a.squawk,
        emergency: a.emergency && a.emergency !== "none" ? a.emergency : undefined,
        category: a.category,
        ias: a.ias,
        tas: a.tas,
        mach: a.mach,
        navAltM: a.nav_altitude_mcp !== undefined ? a.nav_altitude_mcp * 0.3048 : undefined,
        navHeading: a.nav_heading,
        messages: a.messages,
        rssi: a.rssi,
        cls: classify((a.flight ?? "").trim(), a.category, ((a.dbFlags ?? 0) & 1) === 1),
      }));
  }
  return { flights: all, hidden: optedOut, total: all.length + optedOut, provider, fetchedAt, dataTime, url };
}

export function flightToItem(f: Flight, snap: FlightSnapshot): IntelItem {
  const src = snap.provider === "opensky" ? { name: "OpenSky Network", id: "opensky" } : { name: "adsb.lol", id: "adsblol" };
  const cls = FLIGHT_CLASS[f.cls];
  const ident = f.callsign || f.registration || f.icao24.toUpperCase();
  const m = (v?: number | null) => (v === null || v === undefined ? "—" : `${Math.round(v).toLocaleString()} m (${Math.round(v * 3.28084).toLocaleString()} ft)`);
  const facts: [string, string][] = [
    ["Class", cls.label],
    ["Callsign", f.callsign || "—"],
    ["Registration", f.registration || "—"],
    ["ICAO 24-bit address", f.icao24.toUpperCase()],
    ["Aircraft type", [f.typeCode, f.typeDesc].filter(Boolean).join(" · ") || "—"],
    ...(f.year ? ([["Year built", f.year]] as [string, string][]) : []),
    ["Emitter category", f.category ? `${f.category}${ADSB_CATEGORY[f.category] ? ` · ${ADSB_CATEGORY[f.category]}` : ""}` : "—"],
    ["Barometric altitude", f.onGround ? "On the ground" : m(f.altM)],
    ...(f.altGeomM ? ([["GPS altitude", m(f.altGeomM)]] as [string, string][]) : []),
    ...(f.navAltM ? ([["Selected altitude (autopilot)", m(f.navAltM)]] as [string, string][]) : []),
    ["Ground speed", f.speedKmh !== null ? `${Math.round(f.speedKmh)} km/h (${Math.round(f.speedKmh / 1.852)} kt)` : "—"],
    ...(f.ias ? ([["Indicated airspeed", `${f.ias} kt`]] as [string, string][]) : []),
    ...(f.tas ? ([["True airspeed", `${f.tas} kt`]] as [string, string][]) : []),
    ...(f.mach ? ([["Mach", f.mach.toFixed(3)]] as [string, string][]) : []),
    ["Track", f.track !== null ? `${Math.round(f.track)}°` : "—"],
    ...(f.navHeading !== undefined ? ([["Selected heading", `${Math.round(f.navHeading)}°`]] as [string, string][]) : []),
    ["Vertical rate", f.vRate !== null ? `${f.vRate > 0 ? "+" : ""}${Math.round(f.vRate * 196.85).toLocaleString()} ft/min` : "—"],
    ["Squawk", f.squawk ? `${f.squawk}${f.squawk === "7700" ? " (emergency)" : f.squawk === "7600" ? " (radio failure)" : f.squawk === "7500" ? " (unlawful interference)" : ""}` : "—"],
    ...(f.emergency ? ([["Emergency status", f.emergency]] as [string, string][]) : []),
    ...(f.originCountry ? ([["Registration country", f.originCountry]] as [string, string][]) : []),
    ["Position", `${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}`],
    ...(f.messages ? ([["ADS-B messages received", f.messages.toLocaleString()]] as [string, string][]) : []),
  ];
  const related = [
    ...(f.callsign ? [{ label: "Flight on FlightAware", url: `https://www.flightaware.com/live/flight/${encodeURIComponent(f.callsign)}` }] : []),
    { label: "Aircraft on adsb.lol", url: `https://adsb.lol/?icao=${f.icao24}` },
    ...(f.registration ? [{ label: "Registration on FlightAware", url: `https://www.flightaware.com/resources/registration/${encodeURIComponent(f.registration)}` }] : []),
  ];
  return {
    id: `fl-${f.icao24}`,
    layer: "flights",
    name: `${f.cls === "airline" ? "Flight" : f.cls === "military" ? "Military" : f.cls === "rotorcraft" ? "Helicopter" : "Aircraft"} ${ident}`,
    lat: f.lat,
    lon: f.lon,
    description: `${cls.label} aircraft ${ident}${f.typeDesc ? ` (${f.typeDesc})` : ""}${f.onGround ? " on the ground" : ""}. Position from crowdsourced ADS-B receivers; last contact ${Math.max(0, Math.round((snap.dataTime - f.lastContact) / 1000))} s before the snapshot.`,
    updated: f.lastContact,
    sourceId: src.id,
    sourceName: src.name,
    sourceUrl: snap.provider === "opensky" ? "https://opensky-network.org/network/explorer" : "https://adsb.lol/",
    reliability: "community",
    freshness: "near-real-time",
    category: cls.label,
    severity: f.emergency || ["7500", "7600", "7700"].includes(f.squawk ?? "") ? 1 : 0,
    heading: f.track ?? undefined,
    facts,
    related,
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
