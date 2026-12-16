// Command-centre map: dimmed satellite base, dense icon layers, layer rail with counts, mini globe, AI command bar, live cameras.
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { MapContainer, TileLayer, Polyline, GeoJSON, useMap, useMapEvents, ZoomControl } from "react-leaflet";
import L from "leaflet";
import {
  Menu, Search, Eye, EyeOff, Plane, Ship, Satellite, Cctv, Factory, Activity, CloudLightning, Newspaper, Flame, Bot, Send, X, Loader2, LayoutGrid, Crosshair, ChevronDown, ChevronUp, Radar, Layers as LayersIcon, ListTree,
} from "lucide-react";
import { useAsync, useDebounced } from "../lib/hooks";
import { useSettings } from "../lib/settings";
import { getQuakes, quakeToItem, getEonet, getGdacs, getFirms } from "../lib/sources/events";
import { getNwsAlerts, nwsToItem } from "../lib/sources/weather";
import { newsGeo } from "../lib/sources/news";
import { loadAirports, airportToItem, getFlightsArea, flightToItem, FLIGHT_CLASS, type FlightClass } from "../lib/sources/aviation";
import { loadPorts, portToItem, getAisSnapshot, vesselToItem, geocode, type Place } from "../lib/sources/geo";
import { CAM_SOURCES, loadCameras, cameraToItem, distanceKm, type Camera } from "../lib/sources/cameras";
import { loadSatGroup, SatTracker, satToItem, satClass, SAT_GROUPS, type Omm } from "../lib/sources/satellites";
import { GlyphLayer, type GlyphGroup } from "../components/map/GlyphLayer";
import type { IconName } from "../components/map/glyphs";
import { MiniGlobe } from "../components/map/MiniGlobe";
import { CameraView } from "../components/map/CameraView";
import { InfoCard, seedAssistant } from "../components/InfoCard";
import { getServerStatus } from "../lib/net";
import type { IntelItem } from "../lib/types";
import { cx } from "../components/ui";

type LayerId = "flights" | "ships" | "satellites" | "cameras" | "infrastructure" | "events" | "alerts" | "news" | "fires";
const LAYERS: { id: LayerId; label: string; icon: ComponentType<{ className?: string }>; color: string; note: string }[] = [
  { id: "flights", label: "Flights", icon: Plane, color: "#e0f2fe", note: "Commercial, private, military and helicopter traffic from public ADS-B (adsb.lol), loaded around the map view. Aircraft whose owners opted out of public display (FAA LADD/PIA) are left out." },
  { id: "ships", label: "Ships", icon: Ship, color: "#a3e635", note: "AIS snapshot for the view; commercial (Class A) vessels only. Needs the free AISSTREAM_API_KEY on the server." },
  { id: "satellites", label: "Satellites", icon: Satellite, color: "#c4b5fd", note: "Positions computed now from CelesTrak orbital elements (SGP4)." },
  { id: "cameras", label: "Cameras", icon: Cctv, color: "#14b8a6", note: "Public state DOT traffic cameras: 511PA and other 511 systems, Caltrans." },
  { id: "infrastructure", label: "Infrastructure", icon: Factory, color: "#fbbf24", note: "Major airports (OurAirports) and ports (Natural Earth)." },
  { id: "events", label: "Events", icon: Activity, color: "#f97316", note: "Earthquakes (USGS), natural events (NASA EONET), disaster alerts (GDACS)." },
  { id: "alerts", label: "Weather alerts", icon: CloudLightning, color: "#f43f5e", note: "Active US National Weather Service warnings and watches." },
  { id: "news", label: "Intelligence (news)", icon: Newspaper, color: "#c084fc", note: "Places mentioned in the last 24 h of world news (GDELT). Reported, not verified." },
  { id: "fires", label: "Fires", icon: Flame, color: "#fb7185", note: "NASA FIRMS satellite fire detections, last 24 h. Needs a free MAP_KEY in Settings." },
];
const STORE = "atelier-osint:cc-layers";
const BASES = {
  imagery: { label: "Satellite (dimmed)", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics", cls: "cc-dim", maxNativeZoom: 19 },
  dark: { label: "Dark", url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", attribution: "&copy; Esri, HERE, Garmin, OpenStreetMap contributors", cls: "", maxNativeZoom: 16 },
  imageryfull: { label: "Satellite (full colour)", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics", cls: "", maxNativeZoom: 19 },
} as const;
type BaseId = keyof typeof BASES;
const LABELS = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";

const eventIcon = (i: IntelItem): IconName =>
  i.layer === "quakes" ? "Activity" : i.category === "Wildfires" ? "Flame" : i.category === "Volcanoes" ? "Mountain" : i.category === "Severe Storms" ? "Wind" : i.category?.includes("Ice") ? "Snowflake" : i.category === "Floods" ? "Droplets" : i.category?.startsWith("TC") || i.name.toLowerCase().includes("cyclone") ? "Wind" : "TriangleAlert";

export default function CommandMap({ params }: { params: URLSearchParams }) {
  const settings = useSettings();
  const [on, setOn] = useState<Set<LayerId>>(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) return new Set(JSON.parse(raw));
    } catch {
      /* ignore */
    }
    return new Set<LayerId>(["flights", "satellites", "cameras", "infrastructure", "events", "alerts"]);
  });
  const toggle = (id: LayerId) =>
    setOn((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      localStorage.setItem(STORE, JSON.stringify([...n]));
      return n;
    });
  const [base, setBase] = useState<BaseId>(() => (localStorage.getItem("atelier-osint:cc-base") as BaseId) || "imagery");
  const [view, setView] = useState<{ bbox: [number, number, number, number]; zoom: number; center: [number, number] }>({ bbox: [-130, 20, -60, 52], zoom: 4, center: [39.9, -75.6] });
  const [selected, setSelected] = useState<IntelItem | null>(null);
  const [hover, setHover] = useState<{ item: IntelItem; x: number; y: number } | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [rail, setRail] = useState(() => window.innerWidth >= 900);
  const [wall, setWall] = useState(false);
  const [satGroup, setSatGroup] = useState("active");
  const [flCls, setFlCls] = useState<Set<FlightClass>>(() => new Set(Object.keys(FLIGHT_CLASS) as FlightClass[]));
  const [camSrcs] = useState<string[]>(() => CAM_SOURCES.map((s) => s.id));

  const initial = useMemo(() => {
    const lat = Number(params.get("lat"));
    const lon = Number(params.get("lon"));
    return params.get("lat") ? { lat, lon, zoom: Number(params.get("z")) || 8 } : { lat: 39.95, lon: -77.5, zoom: 6 };
  }, [params]);
  useEffect(() => {
    if (params.get("cams") === "1") setWall(true);
  }, [params]);
  useEffect(() => {
    if (wall && window.innerWidth < 1100) setRail(false);
  }, [wall]);

  // ---------- data
  const global = view.zoom <= 5;
  const vb = useDebounced(view.bbox, 900);
  const flightKey = vb.map((v) => (v / 3).toFixed(0)).join(",");
  const flights = useAsync(() => getFlightsArea(vb, global ? 9 : 6), [flightKey], { enabled: on.has("flights"), refreshMs: 90_000 });
  const [aisReq, setAisReq] = useState(0);
  const ais = useAsync(() => getAisSnapshot(vb), [aisReq], { enabled: on.has("ships") && aisReq > 0 });
  useEffect(() => {
    if (on.has("ships") && view.zoom >= 5 && getServerStatus().ais?.configured) setAisReq((n) => n || 1);
  }, [on, view.zoom]);
  const quakes = useAsync(() => getQuakes(settings.quakeFeed), [settings.quakeFeed], { enabled: on.has("events") });
  const eonet = useAsync(() => getEonet(30), [], { enabled: on.has("events") });
  const gdacs = useAsync(() => getGdacs(), [], { enabled: on.has("events") });
  const nws = useAsync(() => getNwsAlerts(), [], { enabled: on.has("alerts") });
  const news = useAsync(() => newsGeo("(earthquake OR flood OR wildfire OR protest OR explosion OR outage OR attack OR evacuation)", "24h"), [], { enabled: on.has("news") });
  const airports = useAsync(() => loadAirports(), [], { enabled: on.has("infrastructure") });
  const ports = useAsync(() => loadPorts(), [], { enabled: on.has("infrastructure") });
  const firms = useAsync(() => getFirms(settings.firmsKey, global ? [-180, -60, 180, 75] : vb, 1), [settings.firmsKey, global ? "w" : vb.join()], { enabled: on.has("fires") && !!settings.firmsKey });

  // cameras: every source loads in parallel; each one fails independently
  const [cams, setCams] = useState<Record<string, { cameras?: Camera[]; error?: string; loading?: boolean }>>({});
  const camsWanted = on.has("cameras") || wall;
  useEffect(() => {
    if (!camsWanted) return;
    for (const s of camSrcs) {
      if (cams[s]?.cameras || cams[s]?.loading) continue;
      setCams((c) => ({ ...c, [s]: { loading: true } }));
      loadCameras(s)
        .then((r) => setCams((c) => ({ ...c, [s]: { cameras: r.cameras } })))
        .catch((e) => setCams((c) => ({ ...c, [s]: { error: (e as Error).message } })));
    }
  }, [camsWanted, camSrcs]); // eslint-disable-line react-hooks/exhaustive-deps
  const camItems = useMemo(() => camSrcs.flatMap((s) => (cams[s]?.cameras ?? []).map(cameraToItem)), [cams, camSrcs]);

  // satellites: SGP4 in a worker, positions mutate in place every 4 s
  const sats = useAsync(() => loadSatGroup(satGroup), [satGroup], { enabled: on.has("satellites") });
  const satItems = useRef<IntelItem[]>([]);
  const satAlt = useRef<Float32Array>(new Float32Array());
  const tracker = useRef<SatTracker | null>(null);
  const glyph = useRef<GlyphLayer | null>(null);
  const [satCount, setSatCount] = useState(0);
  const [satVer, setSatVer] = useState(0);
  const satOn = on.has("satellites");
  const [track, setTrack] = useState<[number, number][][]>([]);
  useEffect(() => {
    if (!sats.data || !satOn) return;
    const omm = sats.data.omm;
    satItems.current = omm.map((o, i) => satToItem(o, i, NaN, NaN, 0, sats.data!.fetchedAt));
    setSatVer((v) => v + 1);
    const t = new SatTracker((pos) => {
      const items = satItems.current;
      let n = 0;
      for (let i = 0; i < items.length; i++) {
        items[i].lat = pos[i * 3];
        items[i].lon = pos[i * 3 + 1];
        if (Number.isFinite(pos[i * 3])) n++;
      }
      satAlt.current = pos.filter((_, k) => k % 3 === 2) as Float32Array;
      setSatCount(n);
      glyph.current?.refresh();
    });
    t.load(omm as never);
    t.tick();
    const iv = setInterval(() => t.tick(), 4000);
    tracker.current = t;
    return () => {
      clearInterval(iv);
      t.dispose();
      tracker.current = null;
    };
  }, [sats.data, satOn]);

  // ---------- glyph groups
  const groups: GlyphGroup[] = useMemo(() => {
    const evts = [...(quakes.data?.quakes ?? []).filter((q) => q.mag >= 3).map(quakeToItem), ...(eonet.data?.items ?? []), ...(gdacs.data?.items ?? [])];
    return [
      { id: "infrastructure", kind: "badge", z: 1, visible: on.has("infrastructure"), minZoom: 3, items: [...(airports.data ?? []).filter((a) => a.type === "large").map(airportToItem), ...(ports.data ?? []).map(portToItem)], badge: (i) => (i.layer === "ports" ? { color: "#0f766e", icon: "Anchor", size: 16 } : { color: "#1d4ed8", icon: "PlaneLanding", size: 16 }) },
      { id: "cameras", kind: "camera", z: 2, visible: on.has("cameras"), minZoom: 5, items: camItems },
      { id: "satellites", kind: "cross", z: 3, visible: on.has("satellites"), items: satItems.current, color: (i) => satClass(i.name).color },
      { id: "fires", kind: "dot", z: 4, visible: on.has("fires"), items: firms.data?.items ?? [], color: () => "#fb7185", size: () => 2 },
      { id: "alerts", kind: "badge", z: 5, visible: on.has("alerts"), items: (nws.data?.alerts ?? []).map(nwsToItem).filter((x): x is IntelItem => !!x), badge: (i) => ({ color: (i.severity ?? 0) >= 0.75 ? "#be123c" : (i.severity ?? 0) >= 0.5 ? "#c2410c" : "#a16207", icon: "CloudLightning", size: 16 }) },
      { id: "news", kind: "badge", z: 6, visible: on.has("news"), items: news.data?.items ?? [], badge: () => ({ color: "#7e22ce", icon: "Newspaper", size: 16 }) },
      { id: "events", kind: "badge", z: 7, visible: on.has("events"), items: evts, badge: (i) => ({ color: (i.severity ?? 0) >= 0.85 ? "#dc2626" : (i.severity ?? 0) >= 0.55 ? "#ea580c" : "#ca8a04", icon: eventIcon(i), size: 15 + (i.severity ?? 0) * 8 }) },
      { id: "ships", kind: "ship", z: 8, visible: on.has("ships"), items: ais.data ? ais.data.vessels.map((v) => vesselToItem(v, ais.data!.collectedAt)) : [] },
      { id: "flights", kind: "plane", z: 9, visible: on.has("flights"), items: flights.data ? flights.data.flights.filter((f) => !f.onGround && flCls.has(f.cls)).map((f) => flightToItem(f, flights.data!)) : [], color: (i) => ((i.severity ?? 0) >= 1 ? "#ef4444" : Object.values(FLIGHT_CLASS).find((c) => c.label === i.category)?.color ?? "#f8fafc") },
    ];
  }, [on, airports.data, ports.data, camItems, satVer, firms.data, nws.data, news.data, quakes.data, eonet.data, gdacs.data, ais.data, flights.data, flCls]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => glyph.current?.setGroups(groups), [groups]);
  useEffect(() => glyph.current?.setSelected(selected?.id), [selected]);

  const counts: Record<LayerId, { n: number; loading: boolean; error?: string }> = {
    flights: { n: groups.find((g) => g.id === "flights")!.items.length, loading: flights.loading, error: flights.error },
    ships: { n: ais.data?.vessels.length ?? 0, loading: ais.loading, error: ais.error ?? (on.has("ships") && !getServerStatus().ais?.configured ? "Server AIS key not set" : on.has("ships") && view.zoom < 5 ? "Zoom in to sample" : undefined) },
    satellites: { n: satCount, loading: sats.loading, error: sats.error },
    cameras: { n: camItems.length, loading: camSrcs.some((s) => cams[s]?.loading), error: camSrcs.every((s) => cams[s]?.error) && camSrcs.length ? "Camera sources unavailable" : undefined },
    infrastructure: { n: groups.find((g) => g.id === "infrastructure")!.items.length, loading: airports.loading || ports.loading, error: airports.error ?? ports.error },
    events: { n: groups.find((g) => g.id === "events")!.items.length, loading: quakes.loading || eonet.loading || gdacs.loading, error: quakes.error && eonet.error ? quakes.error : undefined },
    alerts: { n: groups.find((g) => g.id === "alerts")!.items.length, loading: nws.loading, error: nws.error },
    news: { n: news.data?.items.length ?? 0, loading: news.loading, error: news.error },
    fires: { n: firms.data?.items.length ?? 0, loading: firms.loading, error: !settings.firmsKey ? "Needs free MAP_KEY" : firms.error },
  };

  // selecting a satellite: fresh card + 100-minute ground track
  const pick = (i: IntelItem | null) => {
    setTrack([]);
    if (i?.layer === "satellites" && i.satIndex !== undefined && sats.data) {
      const o = sats.data.omm[i.satIndex] as Omm;
      const fresh = satToItem(o, i.satIndex, i.lat, i.lon, satAlt.current[i.satIndex] ?? 0, sats.data.fetchedAt);
      setSelected(fresh);
      tracker.current?.track(i.satIndex, 100).then((pts) => setTrack(splitDateline(pts)));
      return;
    }
    setSelected(i);
  };

  const nearest = useMemo(() => {
    const all = camSrcs.flatMap((s) => cams[s]?.cameras ?? []);
    const c = { lat: view.center[0], lon: view.center[1] };
    return all
      .map((cam) => ({ cam, d: distanceKm(c, cam) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
  }, [cams, camSrcs, view.center]);

  return (
    <div className="cc-root relative h-screen w-full overflow-hidden bg-[#02060c]">
      <MapContainer center={[initial.lat, initial.lon]} zoom={initial.zoom} minZoom={2} maxZoom={19} worldCopyJump zoomControl={false} preferCanvas className="h-full w-full" attributionControl>
        <TileLayer key={base} url={BASES[base].url} attribution={BASES[base].attribution} maxNativeZoom={BASES[base].maxNativeZoom} maxZoom={19} className={BASES[base].cls} />
        <TileLayer url={LABELS} maxNativeZoom={13} maxZoom={19} zIndex={400} opacity={0.9} attribution="Labels &copy; Esri" />
        {selected?.geometry && selected.geometry.type !== "Point" && <GeoJSON key={selected.id} data={selected.geometry as never} style={() => ({ color: "#22d3ee", weight: 1.5, fillOpacity: 0.08 })} />}
        {track.map((seg, k) => (
          <Polyline key={k} positions={seg} pathOptions={{ color: "#c4b5fd", weight: 1.4, dashArray: "5 4", opacity: 0.9 }} interactive={false} />
        ))}
        <GlyphHost
          onReady={(g) => {
            glyph.current = g;
            g.setGroups(groups);
          }}
          onPick={(i) => pick(i)}
          onHover={(i, p) => setHover(i && p ? { item: i, x: p.x, y: p.y } : null)}
        />
        <ViewWatch onView={setView} onMap={setMap} />
        <ZoomControl position="bottomright" />
      </MapContainer>

      <div className="cc-scan pointer-events-none absolute inset-0 z-[440]" />

      {hover && (
        <div className="pointer-events-none absolute z-[1200] -translate-x-1/2 -translate-y-full rounded border border-cyan-400/40 bg-[#03101a]/95 px-2 py-1 font-mono text-[11px] text-cyan-100 shadow-lg" style={{ left: hover.x, top: hover.y - 12 }}>
          {hover.item.name}
          {hover.item.category && <span className="ml-1.5 text-cyan-400/70">· {hover.item.category}</span>}
        </div>
      )}

      {/* top-left: brand + search */}
      <div className="absolute left-3 top-3 z-[1100] flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2">
        <div className="cc-panel flex items-center gap-2 px-2 py-1.5">
          <button onClick={() => window.dispatchEvent(new Event("atelier:menu"))} className="rounded p-1 text-cyan-300 hover:bg-cyan-400/10" aria-label="Open navigation">
            <Menu className="size-4" />
          </button>
          <Radar className="size-5 text-cyan-400" />
          <div className="pr-1 leading-tight">
            <div className="font-mono text-[12px] font-bold tracking-[0.25em] text-cyan-100">ATELIER</div>
            <div className="font-mono text-[9px] tracking-[0.3em] text-cyan-400/70">OSINT · GLOBAL OPS</div>
          </div>
        </div>
        <PlaceSearch
          onPick={(p) => {
            if (p.bbox) map?.flyToBounds([[p.bbox[1], p.bbox[0]], [p.bbox[3], p.bbox[2]]], { maxZoom: 12, duration: 1.2 });
            else map?.flyTo([p.lat, p.lon], 11, { duration: 1.2 });
            setWall(true);
          }}
        />
        <button onClick={() => setWall((w) => !w)} className={cx("cc-panel flex items-center gap-1.5 px-2.5 py-2 font-mono text-[11px] uppercase tracking-wider", wall ? "text-cyan-200" : "text-cyan-400/80")}>
          <LayoutGrid className="size-3.5" /> Camera wall
        </button>
      </div>

      {/* right rail: layers & filters */}
      <div className={cx("absolute right-3 top-3 z-[1100] w-[248px] max-sm:top-[6.25rem] max-w-[calc(100%-1.5rem)]", !rail && "w-auto")}>
        <div className="cc-panel">
          <button onClick={() => setRail((r) => !r)} className="flex w-full items-center gap-2 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-cyan-200">
            <ListTree className="size-3.5" /> Layers &amp; filters
            {rail ? <ChevronUp className="ml-auto size-3.5" /> : <ChevronDown className="ml-auto size-3.5" />}
          </button>
          {rail && (
            <div className="max-h-[calc(100vh-7rem)] overflow-y-auto border-t border-cyan-500/15 pb-1">
              {LAYERS.map((l) => {
                const c = counts[l.id];
                const active = on.has(l.id);
                return (
                  <div key={l.id} className="group border-b border-cyan-500/5 px-3 py-1.5 last:border-0">
                    <div className="flex items-center gap-2">
                      <l.icon className={cx("size-3.5", active ? "" : "opacity-40")} />
                      <span className={cx("flex-1 text-[12px]", active ? "text-cyan-50" : "text-slate-500")} title={l.note}>{l.label}</span>
                      {active && (c.loading ? <Loader2 className="size-3 animate-spin text-cyan-400" /> : c.error && !c.n ? <span className="max-w-[80px] truncate text-[9px] text-amber-300" title={c.error}>{c.error}</span> : <span className="font-mono text-[11px] text-cyan-300">{c.n.toLocaleString()}</span>)}
                      <button onClick={() => toggle(l.id)} className="rounded p-0.5 text-cyan-400/80 hover:text-cyan-200" aria-label={`${active ? "Hide" : "Show"} ${l.label}`} aria-pressed={active}>
                        {active ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5 opacity-50" />}
                      </button>
                    </div>
                    {active && l.id === "satellites" && (
                      <select value={satGroup} onChange={(e) => setSatGroup(e.target.value)} className="mt-1 w-full rounded border border-cyan-500/20 bg-[#03101a] px-1 py-0.5 text-[11px] text-cyan-100" aria-label="Satellite group">
                        {SAT_GROUPS.map((g) => (
                          <option key={g.id} value={g.id}>{g.label}</option>
                        ))}
                      </select>
                    )}
                    {active && l.id === "cameras" && view.zoom < 5 && <div className="mt-0.5 text-[10px] text-cyan-400/60">Zoom in to see camera markers</div>}
                    {active && l.id === "flights" && (
                      <div className="mt-1 space-y-0.5">
                        {(Object.keys(FLIGHT_CLASS) as FlightClass[]).map((k) => (
                          <label key={k} className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-slate-300">
                            <input type="checkbox" className="size-3 accent-cyan-500" checked={flCls.has(k)} onChange={() => setFlCls((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })} />
                            <span className="size-2 rounded-full" style={{ background: FLIGHT_CLASS[k].color }} />
                            <span className="flex-1">{FLIGHT_CLASS[k].label}</span>
                            <span className="font-mono text-cyan-400/70">{flights.data ? flights.data.flights.filter((f) => f.cls === k && !f.onGround).length : ""}</span>
                          </label>
                        ))}
                        {flights.data && <div className="text-[10px] text-cyan-400/60">{global ? "Around map centre" : "In view"} · adsb.lol · {flights.data.hidden} opted-out hidden · red = emergency squawk</div>}
                      </div>
                    )}
                    {active && l.id === "ships" && getServerStatus().ais?.configured && view.zoom >= 5 && (
                      <button onClick={() => setAisReq((n) => n + 1)} className="mt-0.5 text-[10px] text-cyan-300 hover:underline">Sample AIS for this view</button>
                    )}
                  </div>
                );
              })}
              <div className="border-t border-cyan-500/15 px-3 py-2">
                <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-cyan-400/70"><LayersIcon className="size-3" /> Base</div>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(BASES) as BaseId[]).map((b) => (
                    <button key={b} onClick={() => { setBase(b); localStorage.setItem("atelier-osint:cc-base", b); }} className={cx("rounded border px-1.5 py-0.5 text-[10px]", base === b ? "border-cyan-400/60 bg-cyan-400/10 text-cyan-100" : "border-cyan-500/15 text-slate-400")}>{BASES[b].label}</button>
                  ))}
                </div>
                <a href="#/map?classic=1" className="mt-2 block text-[10px] text-cyan-400/70 hover:underline">Open classic map (all layers &amp; filters)</a>
              </div>
              <p className="px-3 pb-2 text-[9.5px] leading-snug text-slate-500">Public broadcast data only. No people, owner names or pleasure craft are shown.</p>
            </div>
          )}
        </div>
      </div>

      {/* camera wall */}
      {wall && (
        <div className="absolute left-3 top-[4.25rem] z-[1100] w-[min(560px,calc(100%-1.5rem))]">
          <div className="cc-panel">
            <div className="flex items-center gap-2 border-b border-cyan-500/15 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-cyan-200">
              <Cctv className="size-3.5" /> Nearest public cameras
              <span className="ml-1 normal-case tracking-normal text-cyan-400/60">to map centre</span>
              <a href={`#/cameras?lat=${view.center[0].toFixed(4)}&lon=${view.center[1].toFixed(4)}`} className="ml-auto text-[10px] normal-case tracking-normal text-cyan-300 hover:underline">Open camera page</a>
              <button onClick={() => setWall(false)} className="rounded p-0.5 text-cyan-400 hover:text-cyan-100" aria-label="Close camera wall"><X className="size-3.5" /></button>
            </div>
            {nearest.length === 0 ? (
              <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-cyan-300/80"><Loader2 className="size-3.5 animate-spin" /> Loading camera lists…</div>
            ) : (
              <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto p-2 sm:grid-cols-3">
                {nearest.map(({ cam, d }) => (
                  <div key={cam.src + cam.id} className="min-w-0">
                    <button className="block w-full text-left" onClick={() => { const it = cameraToItem(cam); setSelected(it); map?.flyTo([cam.lat, cam.lon], Math.max(view.zoom, 13)); }}>
                      <CameraView cam={cameraToItem(cam).camera!} name={cam.name} compact />
                    </button>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-cyan-300/80">{CAM_SOURCES.find((s) => s.id === cam.src)?.name} · {d < 10 ? d.toFixed(1) : Math.round(d)} km</div>
                  </div>
                ))}
              </div>
            )}
            {nearest[0] && nearest[0].d > 150 && <div className="border-t border-cyan-500/15 px-3 py-1.5 text-[10px] text-amber-300/90">No public camera feed within 150 km. Covered: {CAM_SOURCES.map((s) => s.region).join(", ")}.</div>}
          </div>
        </div>
      )}

      {/* selected item */}
      {selected && (
        <div className={cx("absolute z-[1150] max-h-[calc(100%-11rem)] w-[360px] max-w-[calc(100%-1.5rem)] overflow-y-auto", rail ? "right-[268px] top-3 max-[900px]:right-3 max-[900px]:top-auto max-[900px]:bottom-3" : "right-3 top-14")}>
          <div className="cc-panel space-y-2 p-2">
            {selected.camera && <CameraView key={selected.id} cam={selected.camera} name={selected.name} />}
            <InfoCard item={selected} onClose={() => { setSelected(null); setTrack([]); }} />
          </div>
        </div>
      )}

      {/* bottom-left globe */}
      <div className="absolute bottom-6 left-3 z-[1050] max-sm:hidden">
        <MiniGlobe center={view.center} zoom={view.zoom} />
      </div>

      {/* bottom AI command bar */}
      <AiBar selected={selected} />

      <button onClick={() => map?.flyTo([initial.lat, initial.lon], initial.zoom)} className="cc-panel absolute bottom-[7.5rem] right-[10px] z-[1050] p-1.5 text-cyan-300" title="Reset view" aria-label="Reset view">
        <Crosshair className="size-4" />
      </button>
    </div>
  );
}

function splitDateline(pts: [number, number][]): [number, number][][] {
  const out: [number, number][][] = [[]];
  for (let i = 0; i < pts.length; i++) {
    if (i && Math.abs(pts[i][1] - pts[i - 1][1]) > 180) out.push([]);
    out[out.length - 1].push(pts[i]);
  }
  return out;
}

function GlyphHost({ onReady, onPick, onHover }: { onReady: (g: GlyphLayer) => void; onPick: (i: IntelItem | null) => void; onHover: (i: IntelItem | null, p?: L.Point) => void }) {
  const map = useMap();
  const cb = useRef({ onPick, onHover });
  cb.current = { onPick, onHover };
  useEffect(() => {
    const g = new GlyphLayer(
      (i) => cb.current.onPick(i),
      (i, p) => cb.current.onHover(i, p),
    );
    g.addTo(map);
    onReady(g);
    return () => {
      g.remove();
    };
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ViewWatch({ onView, onMap }: { onView: (v: { bbox: [number, number, number, number]; zoom: number; center: [number, number] }) => void; onMap: (m: L.Map) => void }) {
  const map = useMapEvents({
    moveend: () => emit(),
  });
  const emit = () => {
    const b = map.getBounds();
    const c = map.getCenter();
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    onView({ bbox: [clamp(b.getWest(), -180, 180), clamp(b.getSouth(), -85, 85), clamp(b.getEast(), -180, 180), clamp(b.getNorth(), -85, 85)], zoom: map.getZoom(), center: [c.lat, ((((c.lng + 180) % 360) + 360) % 360) - 180] });
  };
  useEffect(() => {
    onMap(map);
    emit();
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function PlaceSearch({ onPick }: { onPick: (p: Place) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await geocode(q.trim());
      setRes(r);
      if (!r.length) setErr("No place found");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="relative">
      <form onSubmit={(e) => { e.preventDefault(); void run(); }} className="cc-panel flex items-center gap-1.5 px-2 py-1.5">
        {busy ? <Loader2 className="size-3.5 animate-spin text-cyan-400" /> : <Search className="size-3.5 text-cyan-400" />}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place (shows nearby cameras)" className="w-[220px] bg-transparent font-mono text-[12px] text-cyan-50 placeholder:text-cyan-400/40 focus:outline-none max-sm:w-[150px]" aria-label="Search a place" />
      </form>
      {(res.length > 0 || err) && (
        <div className="cc-panel absolute left-0 top-full mt-1 w-[320px] max-w-[85vw] overflow-hidden">
          {err && <div className="px-3 py-2 text-[11px] text-amber-300">{err}</div>}
          {res.map((p) => (
            <button key={p.name + p.lat} onClick={() => { onPick(p); setRes([]); }} className="block w-full truncate px-3 py-1.5 text-left text-[12px] text-cyan-50 hover:bg-cyan-400/10">{p.name}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function AiBar({ selected }: { selected: IntelItem | null }) {
  const [q, setQ] = useState("");
  const send = () => {
    const question = q.trim() || (selected ? `Brief me on ${selected.name}: what is it, what do the sources say, and what should I verify?` : "Give me a situation brief of the most significant events right now.");
    seedAssistant(question, selected ?? undefined, ["live"]);
  };
  return (
    <div className="absolute bottom-6 left-1/2 z-[1060] w-[min(560px,calc(100%-1.5rem))] -translate-x-1/2 sm:left-[calc(50%+40px)]">
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="cc-panel flex items-center gap-2 px-3 py-2">
        <Bot className="size-4 shrink-0 text-cyan-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={selected ? `Ask ATELIER INTELLIGENCE about ${selected.name}…` : "Ask ATELIER INTELLIGENCE… (live events attached)"} className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-cyan-50 placeholder:text-cyan-400/40 focus:outline-none" aria-label="Ask the AI assistant" />
        <button type="submit" className="rounded bg-cyan-500/15 p-1.5 text-cyan-200 hover:bg-cyan-500/25" aria-label="Send to assistant"><Send className="size-3.5" /></button>
      </form>
    </div>
  );
}
