import { useCallback, useEffect, useMemo, useState } from "react";
import { GeoJSON, Polyline } from "react-leaflet";
import type L from "leaflet";
import { ChevronLeft, ChevronRight, RefreshCw, KeyRound } from "lucide-react";
import { IntelMap, type MapLayer, type MapView } from "../components/IntelMap";
import { Badge, Button, Checkbox, Input, Select, Spinner, cx } from "../components/ui";
import { useAsync, useDebounced } from "../lib/hooks";
import { useSettings } from "../lib/settings";
import { getQuakes, quakeToItem, getEonet, getGdacs, getFirms } from "../lib/sources/events";
import { getCityWeather, cityWeatherToItem, getNwsAlerts, nwsToItem, getRadarTiles, gibsUrl, GIBS_LAYERS } from "../lib/sources/weather";
import { newsGeo } from "../lib/sources/news";
import { loadAirports, airportToItem, getFlights, flightToItem } from "../lib/sources/aviation";
import { loadPorts, portToItem, loadShippingLanes, loadCountryShapes, loadAdmin1, loadCities, overpassInfra, INFRA_CATEGORIES, getAisSnapshot, vesselToItem } from "../lib/sources/geo";
import { STATIC_OVERLAYS, type TileOverlay } from "../lib/basemaps";
import type { IntelItem } from "../lib/types";
import { getServerStatus } from "../lib/net";

type LayerId =
  | "quakes" | "eonet" | "gdacs" | "firms" | "newsgeo" | "airports" | "flights" | "ports" | "lanes" | "seamarks" | "vessels"
  | "weather" | "nws" | "radar" | "precip" | "clouds" | "infra" | "rail" | "boundaries" | "admin1";

const GROUPS: { title: string; layers: { id: LayerId; label: string; color: string; hint?: string }[] }[] = [
  { title: "World events & hazards", layers: [
    { id: "quakes", label: "Earthquakes (USGS)", color: "#f97316" },
    { id: "eonet", label: "Natural events (NASA EONET)", color: "#facc15" },
    { id: "gdacs", label: "Disaster alerts (GDACS)", color: "#ef4444" },
    { id: "firms", label: "Fire detections (NASA FIRMS)", color: "#fb7185", hint: "Needs free MAP_KEY in Settings" },
  ] },
  { title: "News & events", layers: [{ id: "newsgeo", label: "Geolocated news (GDELT GEO)", color: "#c084fc" }] },
  { title: "Aviation", layers: [
    { id: "airports", label: "Airports (OurAirports)", color: "#38bdf8" },
    { id: "flights", label: "Airline flights in view (ADS-B)", color: "#22d3ee", hint: "Loads for the current view" },
  ] },
  { title: "Maritime", layers: [
    { id: "ports", label: "Ports (Natural Earth)", color: "#2dd4bf" },
    { id: "lanes", label: "Shipping lanes", color: "#0ea5e9" },
    { id: "seamarks", label: "Sea marks (OpenSeaMap tiles)", color: "#67e8f9" },
    { id: "vessels", label: "Vessels in view (AIS snapshot)", color: "#a3e635", hint: "Needs AISSTREAM_API_KEY on server" },
  ] },
  { title: "Weather", layers: [
    { id: "weather", label: "City conditions (Open-Meteo)", color: "#93c5fd" },
    { id: "nws", label: "US weather alerts (NWS)", color: "#f43f5e" },
    { id: "radar", label: "Precipitation radar (RainViewer)", color: "#60a5fa" },
    { id: "precip", label: "Global precipitation (NASA IMERG)", color: "#818cf8" },
    { id: "clouds", label: "Satellite clouds (NASA VIIRS, daily)", color: "#e2e8f0" },
  ] },
  { title: "Infrastructure", layers: [
    { id: "infra", label: "Infrastructure in view (OSM)", color: "#fbbf24", hint: "Zoom in; queries OpenStreetMap" },
    { id: "rail", label: "Railways (OpenRailwayMap tiles)", color: "#a78bfa" },
  ] },
  { title: "Boundaries", layers: [
    { id: "boundaries", label: "Country boundaries", color: "#64748b" },
    { id: "admin1", label: "States / provinces (1:50m)", color: "#475569" },
  ] },
];

const STORE = "atelier-osint:map-layers";

export default function MapPage({ params }: { params: URLSearchParams }) {
  const settings = useSettings();
  const [on, setOn] = useState<Set<LayerId>>(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) return new Set(JSON.parse(raw));
    } catch {
      /* ignore */
    }
    return new Set(["quakes", "eonet", "gdacs", "boundaries"] as LayerId[]);
  });
  const toggle = (id: LayerId, v: boolean) =>
    setOn((s) => {
      const n = new Set(s);
      if (v) n.add(id);
      else n.delete(id);
      localStorage.setItem(STORE, JSON.stringify([...n]));
      return n;
    });
  const [panel, setPanel] = useState(() => typeof window === "undefined" || window.innerWidth >= 900);
  const [view, setView] = useState<MapView | null>(null);
  const [selected, setSelected] = useState<IntelItem | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);

  // filters
  const [minMag, setMinMag] = useState(2.5);
  const [eonetCat, setEonetCat] = useState("all");
  const [gdacsMin, setGdacsMin] = useState("Green");
  const [newsQuery, setNewsQuery] = useState("(earthquake OR flood OR wildfire OR protest OR explosion OR outage)");
  const debouncedNews = useDebounced(newsQuery, 900);
  const [airportType, setAirportType] = useState("large");
  const [infraCats, setInfraCats] = useState<string[]>(["power", "airport", "port", "dam"]);

  // URL params: #/map?lat=..&lon=..&z=..
  const initial = useMemo(() => {
    const lat = Number(params.get("lat"));
    const lon = Number(params.get("lon"));
    const z = Number(params.get("z"));
    return params.get("lat") ? { lat, lon, zoom: z || 6 } : undefined;
  }, [params]);

  const quakes = useAsync(() => getQuakes(settings.quakeFeed), [settings.quakeFeed], { enabled: on.has("quakes") });
  const eonet = useAsync(() => getEonet(30), [], { enabled: on.has("eonet") });
  const gdacs = useAsync(() => getGdacs(), [], { enabled: on.has("gdacs") });
  const news = useAsync(() => newsGeo(debouncedNews, "24h"), [debouncedNews], { enabled: on.has("newsgeo") && debouncedNews.trim().length > 2 });
  const airports = useAsync(() => loadAirports(), [], { enabled: on.has("airports") });
  const ports = useAsync(() => loadPorts(), [], { enabled: on.has("ports") });
  const lanes = useAsync(() => loadShippingLanes(), [], { enabled: on.has("lanes") });
  const cities = useAsync(async () => getCityWeather(await loadCities()), [], { enabled: on.has("weather") });
  const nws = useAsync(() => getNwsAlerts(), [], { enabled: on.has("nws") });
  const radar = useAsync(() => getRadarTiles(), [], { enabled: on.has("radar") });
  const shapes = useAsync(() => loadCountryShapes(), [], { enabled: on.has("boundaries") });
  const admin1 = useAsync(() => loadAdmin1(), [], { enabled: on.has("admin1") });

  // view-dependent layers load on demand
  const [flightReq, setFlightReq] = useState(0);
  const [infraReq, setInfraReq] = useState(0);
  const [aisReq, setAisReq] = useState(0);
  const [firmsReq, setFirmsReq] = useState(0);
  const viewKey = view ? view.bbox.map((v) => v.toFixed(1)).join(",") : "";
  const tooWideForFlights = !!view && (view.bbox[2] - view.bbox[0] > 60 || view.bbox[3] - view.bbox[1] > 40);
  const flights = useAsync(() => getFlights(settings.flightProvider, view!.bbox), [flightReq, settings.flightProvider], { enabled: on.has("flights") && !!view && !tooWideForFlights });
  const infraOk = !!view && view.zoom >= 6;
  const infra = useAsync(() => overpassInfra(infraCats.filter((c) => (view?.zoom ?? 0) >= INFRA_CATEGORIES[c].minZoom), view!.bbox), [infraReq, infraCats.join()], { enabled: on.has("infra") && infraOk && infraCats.some((c) => (view?.zoom ?? 0) >= INFRA_CATEGORIES[c].minZoom) });
  const ais = useAsync(() => getAisSnapshot(view!.bbox), [aisReq], { enabled: on.has("vessels") && !!view && aisReq > 0 });
  const firms = useAsync(() => getFirms(settings.firmsKey, view!.bbox, 1), [firmsReq, settings.firmsKey], { enabled: on.has("firms") && !!settings.firmsKey && !!view });

  // first-time automatic load for view-based layers when switched on
  useEffect(() => {
    if (on.has("flights") && view) setFlightReq((n) => n || 1);
  }, [on, view]);

  const eonetCats = useMemo(() => [...new Set((eonet.data?.items ?? []).map((i) => i.category ?? ""))].sort(), [eonet.data]);
  const gdacsRank: Record<string, number> = { Green: 0.3, Orange: 0.65, Red: 1 };

  const layers: MapLayer[] = useMemo(() => {
    const L: MapLayer[] = [];
    L.push({
      id: "quakes", label: "Earthquakes", color: "#f97316", visible: on.has("quakes"), loading: quakes.loading, error: quakes.error,
      items: (quakes.data?.quakes ?? []).filter((q) => q.mag >= minMag).map(quakeToItem),
      radius: (i) => 3 + (i.severity ?? 0) * 11,
      colorFor: (i) => ((i.severity ?? 0) > 0.6 ? "#ef4444" : (i.severity ?? 0) > 0.35 ? "#f97316" : "#fbbf24"),
    });
    L.push({ id: "eonet", label: "Natural events", color: "#facc15", visible: on.has("eonet"), loading: eonet.loading, error: eonet.error, items: (eonet.data?.items ?? []).filter((i) => eonetCat === "all" || i.category === eonetCat), radius: () => 5, colorFor: (i) => (i.category === "Wildfires" ? "#fb923c" : i.category === "Severe Storms" ? "#a78bfa" : i.category === "Volcanoes" ? "#ef4444" : i.category?.includes("Ice") ? "#e0f2fe" : "#facc15") });
    L.push({ id: "gdacs", label: "GDACS alerts", color: "#ef4444", visible: on.has("gdacs"), loading: gdacs.loading, error: gdacs.error, items: (gdacs.data?.items ?? []).filter((i) => (i.severity ?? 0) >= gdacsRank[gdacsMin]), radius: (i) => 5 + (i.severity ?? 0) * 6, colorFor: (i) => ((i.severity ?? 0) >= 1 ? "#ef4444" : (i.severity ?? 0) >= 0.6 ? "#fb923c" : "#4ade80") });
    L.push({ id: "firms", label: "Fire detections", color: "#fb7185", visible: on.has("firms"), loading: firms.loading, error: !settings.firmsKey ? "Needs MAP_KEY" : firms.error, items: firms.data?.items ?? [], radius: () => 2.5 });
    L.push({ id: "newsgeo", label: "News mentions", color: "#c084fc", visible: on.has("newsgeo"), loading: news.loading, error: news.error, items: news.data?.items ?? [], radius: (i) => 3 + (i.severity ?? 0) * 10 });
    const apts = (airports.data ?? []).filter((a) => (airportType === "all" ? true : airportType === "medium" ? a.type !== "small" : a.type === "large"));
    L.push({ id: "airports", label: "Airports", color: "#38bdf8", visible: on.has("airports"), loading: airports.loading, error: airports.error, items: apts.map(airportToItem), radius: (i) => (i.name.includes("(") ? 3.5 : 2.5) });
    L.push({ id: "flights", label: "Airline flights", color: "#22d3ee", visible: on.has("flights"), loading: flights.loading, error: tooWideForFlights ? "Zoom in to load flights" : flights.error, items: flights.data ? flights.data.flights.map((f) => flightToItem(f, flights.data!)) : [], radius: () => 3 });
    L.push({ id: "ports", label: "Ports", color: "#2dd4bf", visible: on.has("ports"), loading: ports.loading, error: ports.error, items: (ports.data ?? []).map(portToItem), radius: (i) => 3 });
    L.push({ id: "vessels", label: "Vessels (AIS)", color: "#a3e635", visible: on.has("vessels"), loading: ais.loading, error: ais.error, items: ais.data ? ais.data.vessels.map((v) => vesselToItem(v, ais.data!.collectedAt)) : [], radius: () => 3 });
    L.push({ id: "weather", label: "City conditions", color: "#93c5fd", visible: on.has("weather"), loading: cities.loading, error: cities.error, items: (cities.data?.cities ?? []).map(cityWeatherToItem), radius: () => 5, colorFor: (i) => tempColor(Number(i.facts?.[0]?.[1].replace(/[^\d.-]/g, ""))) });
    L.push({ id: "nws", label: "US weather alerts", color: "#f43f5e", visible: on.has("nws"), loading: nws.loading, error: nws.error, items: (nws.data?.alerts ?? []).map(nwsToItem).filter((x): x is IntelItem => !!x), radius: () => 3, drawGeometry: true, colorFor: (i) => ((i.severity ?? 0) >= 0.75 ? "#f43f5e" : (i.severity ?? 0) >= 0.5 ? "#fb923c" : "#facc15") });
    L.push({ id: "infra", label: "Infrastructure (OSM)", color: "#fbbf24", visible: on.has("infra"), loading: infra.loading, error: !infraOk && on.has("infra") ? "Zoom in (level 6+)" : infra.error, items: infra.data?.items ?? [], radius: () => 4, colorFor: (i) => Object.values(INFRA_CATEGORIES).find((c) => c.label === i.category)?.color ?? "#fbbf24" });
    return L;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, quakes.data, quakes.loading, quakes.error, eonet.data, eonet.loading, eonet.error, gdacs.data, gdacs.loading, gdacs.error, firms.data, firms.loading, firms.error, news.data, news.loading, news.error, airports.data, airports.loading, flights.data, flights.loading, flights.error, ports.data, ports.loading, ais.data, ais.loading, ais.error, cities.data, cities.loading, cities.error, nws.data, nws.loading, nws.error, infra.data, infra.loading, infra.error, minMag, eonetCat, gdacsMin, airportType, tooWideForFlights, infraOk, settings.firmsKey]);

  const overlays: TileOverlay[] = useMemo(() => {
    const o: TileOverlay[] = [];
    if (on.has("clouds")) o.push({ id: "clouds", label: GIBS_LAYERS.truecolor.label, url: gibsUrl("truecolor"), attribution: "NASA GIBS", opacity: 0.55, maxNativeZoom: 9 });
    if (on.has("precip")) o.push({ id: "precip", label: GIBS_LAYERS.precip.label, url: gibsUrl("precip"), attribution: "NASA GIBS / GPM IMERG", opacity: 0.75, maxNativeZoom: 6 });
    if (on.has("radar") && radar.data) o.push({ id: "radar", label: `Radar (${new Date(radar.data.time).toISOString().slice(11, 16)} UTC)`, url: radar.data.url, attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>', opacity: 0.7, maxNativeZoom: 7, zIndex: 350 });
    if (on.has("rail")) o.push(STATIC_OVERLAYS.rail);
    if (on.has("seamarks")) o.push(STATIC_OVERLAYS.seamarks);
    return o;
  }, [on, radar.data]);

  const onCountryClick = useCallback((f: GeoJSON.Feature) => {
    const p = f.properties as { name: string; iso3: string; continent: string; labelX: number; labelY: number };
    setSelected({
      id: `country-${p.iso3}`, layer: "countries", name: p.name, lat: p.labelY, lon: p.labelX,
      description: `${p.name} (${p.continent}). Open the country profile for population, economy, infrastructure, memberships and recent news.`,
      sourceId: "bundled", sourceName: "Natural Earth 1:110m boundaries", sourceUrl: "https://www.naturalearthdata.com/", reliability: "authoritative-dataset", freshness: "static-snapshot", category: "Country",
      related: [{ label: "Open country profile in ATELIER OSINT", url: `#/countries/${p.iso3}` }],
      facts: [["ISO 3166 alpha-3", p.iso3]],
    });
  }, []);

  const loadingAny = layers.some((l) => l.visible && l.loading);

  return (
    <div className="relative flex h-[calc(100vh-3rem)] lg:h-screen">
      <aside className={cx("z-[1001] flex h-full shrink-0 flex-col border-r border-line bg-panel transition-[width] max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:left-0 min-[901px]:relative", panel ? "w-[300px] max-w-[85vw]" : "w-0")}>
        <button onClick={() => setPanel((p) => !p)} className="absolute -right-6 top-16 z-10 rounded-r-md border border-l-0 border-line-2 bg-panel px-0.5 py-3 text-muted hover:text-text" aria-label={panel ? "Hide layer panel" : "Show layer panel"}>
          {panel ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        {panel && (
          <>
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h1 className="text-sm font-semibold">Global Intelligence Map</h1>
                <p className="text-[11px] text-dim">Layer management · click any marker for its source card</p>
              </div>
              {loadingAny && <Spinner />}
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
              {GROUPS.map((g) => (
                <div key={g.title}>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">{g.title}</div>
                  <div className="space-y-1.5">
                    {g.layers.map((l) => (
                      <div key={l.id}>
                        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                          <input type="checkbox" className="size-3.5 accent-cyan-500" checked={on.has(l.id)} onChange={(e) => toggle(l.id, e.target.checked)} />
                          <span className="size-2 rounded-full" style={{ background: l.color }} />
                          <span className="flex-1 text-text">{l.label}</span>
                        </label>
                        {l.hint && on.has(l.id) && <div className="ml-[22px] text-[10px] text-dim">{l.hint}</div>}
                        {on.has(l.id) && layerControls(l.id)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <p className="border-t border-line pt-3 text-[10px] leading-relaxed text-dim">
                Every layer shows how fresh it is in its marker card. Nothing here is simulated: a layer that cannot be reached is marked "unavailable" in the legend. Aircraft and vessels follow the privacy policy in Settings (no private aircraft or pleasure craft).
              </p>
            </div>
          </>
        )}
      </aside>
      <div className="relative min-w-0 flex-1">
        <IntelMap
          layers={layers}
          tileOverlays={overlays}
          selected={selected}
          onSelect={setSelected}
          onView={setView}
          onReady={setMap}
          initial={initial}
          legendExtra={
            <>
              {on.has("flights") && flights.data && <div className="mt-1 text-[10px] text-dim">{flights.data.hidden} non-airline aircraft hidden (privacy)</div>}
              {on.has("vessels") && ais.data && <div className="mt-1 text-[10px] text-dim">AIS: {ais.data.seconds}s sample · {ais.data.hidden} pleasure/sailing craft hidden</div>}
            </>
          }
        >
          {on.has("boundaries") && shapes.data && <GeoJSON key="countries" data={shapes.data} style={() => ({ color: "#3b4d6e", weight: 0.8, fill: true, fillOpacity: 0.02, fillColor: "#1e3a5f" })} onEachFeature={(f, layer) => layer.on("click", () => onCountryClick(f))} />}
          {on.has("admin1") && admin1.data && <GeoJSON key="admin1" data={admin1.data} style={() => ({ color: "#334155", weight: 0.5, fill: false, dashArray: "2 3" })} />}
          {on.has("lanes") && lanes.data && <GeoJSON key="lanes" data={lanes.data} interactive={false} style={(f) => ({ color: "#0ea5e9", weight: f?.properties?.type === "Major" ? 1.8 : f?.properties?.type === "Middle" ? 1 : 0.6, opacity: 0.55 })} />}
          {selected?.layer === "flights" && <FlightRoute item={selected} />}
        </IntelMap>
      </div>
    </div>
  );

  function layerControls(id: LayerId) {
    const box = "ml-[22px] mt-1.5 space-y-1.5 rounded-md border border-line bg-panel-2 p-2 text-[11px]";
    if (id === "quakes")
      return (
        <div className={box}>
          <div className="flex items-center gap-2">
            <span className="w-16 text-muted">Min mag.</span>
            <input type="range" min={0} max={7} step={0.5} value={minMag} onChange={(e) => setMinMag(+e.target.value)} className="flex-1 accent-orange-400" />
            <span className="w-8 font-mono">{minMag}</span>
          </div>
          <div className="text-dim">Feed: {quakes.data?.title ?? settings.quakeFeed} (change in Settings)</div>
        </div>
      );
    if (id === "eonet")
      return (
        <div className={box}>
          <Select value={eonetCat} onChange={(e) => setEonetCat(e.target.value)} className="h-7 w-full text-xs">
            <option value="all">All categories</option>
            {eonetCats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </div>
      );
    if (id === "gdacs")
      return (
        <div className={box}>
          <div className="flex gap-1">
            {["Green", "Orange", "Red"].map((l) => (
              <button key={l} onClick={() => setGdacsMin(l)} className={cx("flex-1 rounded border px-1.5 py-1", gdacsMin === l ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200" : "border-line-2 text-muted")}>
                ≥ {l}
              </button>
            ))}
          </div>
        </div>
      );
    if (id === "newsgeo")
      return (
        <div className={box}>
          <Input value={newsQuery} onChange={(e) => setNewsQuery(e.target.value)} className="h-7 text-xs" aria-label="News query" />
          <div className="text-dim">GDELT query, last 24h. Locations are where articles mention a place.</div>
        </div>
      );
    if (id === "airports")
      return (
        <div className={box}>
          <Select value={airportType} onChange={(e) => setAirportType(e.target.value)} className="h-7 w-full text-xs">
            <option value="large">Large airports (~480)</option>
            <option value="medium">Large + medium (~5,000)</option>
            <option value="all">All with scheduled service</option>
          </Select>
        </div>
      );
    if (id === "flights")
      return (
        <div className={box}>
          <div className="flex items-center gap-2">
            <Button size="sm" icon={<RefreshCw className="size-3" />} onClick={() => setFlightReq((n) => n + 1)} disabled={tooWideForFlights} loading={flights.loading} className="h-7">
              Load for view
            </Button>
            <span className="text-dim">{settings.flightProvider === "opensky" ? "OpenSky" : "adsb.lol"}</span>
          </div>
          {tooWideForFlights && <div className="text-amber-300/90">Zoom in to a region (≤ 60° wide) to load flights.</div>}
          {flights.data && <div className="text-dim">{flights.data.flights.length} airline flights · snapshot {new Date(flights.data.dataTime).toISOString().slice(11, 19)} UTC</div>}
        </div>
      );
    if (id === "vessels")
      return (
        <div className={box}>
          <Button size="sm" icon={<RefreshCw className="size-3" />} onClick={() => setAisReq((n) => n + 1)} loading={ais.loading} className="h-7">
            Collect AIS snapshot
          </Button>
          <div className="text-dim">{getServerStatus().ais?.configured ? "Listens ~12 s to AISStream for this view." : "Server key not detected: set AISSTREAM_API_KEY (free) on the deployment."}</div>
        </div>
      );
    if (id === "firms")
      return (
        <div className={box}>
          {settings.firmsKey ? (
            <Button size="sm" icon={<RefreshCw className="size-3" />} onClick={() => setFirmsReq((n) => n + 1)} loading={firms.loading} className="h-7">
              Reload for view (24 h)
            </Button>
          ) : (
            <a href="#/settings?tab=keys" className="inline-flex items-center gap-1 text-cyan-300 hover:underline">
              <KeyRound className="size-3" /> Add a free FIRMS MAP_KEY
            </a>
          )}
        </div>
      );
    if (id === "infra")
      return (
        <div className={box}>
          {Object.entries(INFRA_CATEGORIES).map(([k, c]) => (
            <Checkbox key={k} checked={infraCats.includes(k)} onChange={(v) => setInfraCats((s) => (v ? [...s, k] : s.filter((x) => x !== k)))} label={<span style={{ color: c.color }}>{c.label}<span className="text-dim"> · z{c.minZoom}+</span></span>} />
          ))}
          <Button size="sm" icon={<RefreshCw className="size-3" />} onClick={() => setInfraReq((n) => n + 1)} loading={infra.loading} disabled={!infraOk} className="h-7">
            Query this view
          </Button>
          {view && <div className="text-dim">Current zoom {view.zoom}{infra.data ? ` · ${infra.data.items.length} features` : ""}</div>}
        </div>
      );
    if (id === "radar" && radar.error) return <div className="ml-[22px] text-[10px] text-rose-300">{radar.error}</div>;
    if (id === "weather") return <div className="ml-[22px] text-[10px] text-dim">{cities.data ? `${cities.data.cities.length} cities, model data` : "Loading city grid…"}</div>;
    return null;
  }
  void viewKey;
  void map;
}

function tempColor(t: number) {
  if (!Number.isFinite(t)) return "#93c5fd";
  if (t <= -10) return "#c4b5fd";
  if (t <= 0) return "#93c5fd";
  if (t <= 10) return "#67e8f9";
  if (t <= 20) return "#86efac";
  if (t <= 28) return "#fde047";
  if (t <= 35) return "#fb923c";
  return "#ef4444";
}

/** Draws the community-reported route for a selected flight (if the route database knows it). */
function FlightRoute({ item }: { item: IntelItem }) {
  const callsign = item.facts?.find((f) => f[0] === "Callsign")?.[1];
  const r = useAsync(async () => {
    const { lookupRoute, greatCircle } = await import("../lib/sources/aviation");
    const route = await lookupRoute({ callsign: callsign!, lat: item.lat, lon: item.lon } as never);
    if (!route || route.airports.length < 2) return null;
    const segs: [number, number][][] = [];
    for (let i = 0; i < route.airports.length - 1; i++) segs.push(greatCircle(route.airports[i], route.airports[i + 1]));
    return { route, segs };
  }, [callsign], { enabled: !!callsign });
  if (!r.data) return null;
  return (
    <>
      {r.data.segs.map((s, i) => (
        <Polyline key={i} positions={s} pathOptions={{ color: "#22d3ee", weight: 1.5, dashArray: "4 4", opacity: 0.8 }} />
      ))}
      <RouteBadge codes={r.data.route.codes} plausible={r.data.route.plausible} />
    </>
  );
}
function RouteBadge({ codes, plausible }: { codes: string; plausible: boolean | null }) {
  return (
    <div className="absolute bottom-7 left-1/2 z-[1000] -translate-x-1/2">
      <Badge tone={plausible === false ? "warn" : "cyan"} title="Route from the adsb.lol community route database; inferred from schedules and can be wrong.">
        Route (community data): {codes}
        {plausible === false ? " · flagged implausible" : ""}
      </Badge>
    </div>
  );
}
