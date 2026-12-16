import { useEffect, useMemo, useState } from "react";
import type L from "leaflet";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { Plane, RefreshCw, ShieldCheck, Timer } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, ExtLink, Input, KV, Loading, Notice, PageHeader, Select, SourceLine, Tabs, cx } from "../components/ui";
import { AXIS, BarList, ChartBox, GRID, TOOLTIP } from "../components/charts";
import { IntelMap, type MapLayer, type MapView } from "../components/IntelMap";
import { useAsync } from "../lib/hooks";
import { useSettings, updateSettings } from "../lib/settings";
import { loadAirports, airportToItem, getFlights, flightToItem, type Airport } from "../lib/sources/aviation";
import { getPointForecast, WMO } from "../lib/sources/weather";
import { fmtNum, fmtTime } from "../lib/net";
import type { IntelItem } from "../lib/types";

const REGIONS: { id: string; label: string; lat: number; lon: number; zoom: number }[] = [
  { id: "us-ne", label: "US Northeast", lat: 40.7, lon: -74, zoom: 6 },
  { id: "eu-w", label: "Western Europe", lat: 50.5, lon: 4, zoom: 5 },
  { id: "uk", label: "United Kingdom", lat: 53, lon: -2, zoom: 6 },
  { id: "gulf", label: "Persian Gulf", lat: 25.2, lon: 53, zoom: 6 },
  { id: "india", label: "India (Delhi–Mumbai)", lat: 23.5, lon: 76, zoom: 5 },
  { id: "east-asia", label: "East Asia", lat: 33, lon: 128, zoom: 5 },
  { id: "sea", label: "Southeast Asia", lat: 6, lon: 106, zoom: 5 },
  { id: "aus", label: "Eastern Australia", lat: -32, lon: 150, zoom: 5 },
  { id: "brazil", label: "Brazil Southeast", lat: -23, lon: -46, zoom: 6 },
];

export default function Aviation() {
  const settings = useSettings();
  const [tab, setTab] = useState<"live" | "airports" | "stats">("live");
  const airports = useAsync(() => loadAirports(), []);
  const [view, setView] = useState<MapView | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [req, setReq] = useState(0);
  const [auto, setAuto] = useState(false);
  const [selected, setSelected] = useState<IntelItem | null>(null);
  const [showAirports, setShowAirports] = useState(true);

  const tooWide = !!view && (view.bbox[2] - view.bbox[0] > 60 || view.bbox[3] - view.bbox[1] > 40);
  const flights = useAsync(() => getFlights(settings.flightProvider, view!.bbox), [req, settings.flightProvider], { enabled: req > 0 && !!view && !tooWide });
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setReq((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [auto]);
  useEffect(() => {
    if (view && req === 0 && !tooWide) setReq(1);
  }, [view, req, tooWide]);

  const layers: MapLayer[] = useMemo(() => {
    const inView = (a: Airport) => !view || (a.lon >= view.bbox[0] && a.lon <= view.bbox[2] && a.lat >= view.bbox[1] && a.lat <= view.bbox[3]);
    const apts = (airports.data ?? []).filter((a) => (view && view.zoom >= 6 ? a.type !== "small" : a.type === "large") && inView(a));
    return [
      { id: "apt", label: "Airports", color: "#38bdf8", visible: showAirports, items: apts.map(airportToItem), loading: airports.loading, error: airports.error, radius: () => 3 },
      { id: "fl", label: "Airline flights", color: "#22d3ee", visible: true, items: flights.data ? flights.data.flights.map((f) => flightToItem(f, flights.data!)) : [], loading: flights.loading, error: tooWide ? "Zoom in to load" : flights.error, radius: () => 3.2, colorFor: (i) => altColor(i) },
    ];
  }, [airports.data, airports.loading, airports.error, flights.data, flights.loading, flights.error, view, tooWide, showAirports]);

  const altBands = useMemo(() => {
    const b = [
      { label: "Ground", min: -1, max: 0.5, count: 0 },
      { label: "< 3 km", min: 0.5, max: 3000, count: 0 },
      { label: "3–6 km", min: 3000, max: 6000, count: 0 },
      { label: "6–9 km", min: 6000, max: 9000, count: 0 },
      { label: "9–11 km", min: 9000, max: 11000, count: 0 },
      { label: "> 11 km", min: 11000, max: 1e9, count: 0 },
    ];
    for (const f of flights.data?.flights ?? []) {
      const a = f.onGround ? 0 : f.altM ?? -2;
      const x = b.find((r) => a >= r.min && a < r.max);
      if (x) x.count++;
    }
    return b;
  }, [flights.data]);
  const airlines = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of (flights.data?.flights ?? []).filter((x) => x.cls === "airline")) m.set(f.callsign.slice(0, 3), (m.get(f.callsign.slice(0, 3)) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value, hint: "ICAO airline designator" })).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [flights.data]);
  const origin = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of flights.data?.flights ?? []) if (f.originCountry) m.set(f.originCountry, (m.get(f.originCountry) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [flights.data]);

  return (
    <div>
      <PageHeader
        icon={<Plane className="size-5" />}
        title="Aviation Intelligence"
        subtitle="Airport reference data and live air traffic (commercial, private, military, helicopters) from crowdsourced ADS-B receivers. Positions are near-real-time (seconds old), coverage depends on volunteer receivers, and routes come from a community database."
        actions={
          <Select value={settings.flightProvider} onChange={(e) => updateSettings({ flightProvider: e.target.value as "opensky" | "adsblol" })} aria-label="Flight data provider">
            <option value="opensky">OpenSky Network</option>
            <option value="adsblol">adsb.lol</option>
          </Select>
        }
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "live", label: "Live air traffic" }, { id: "airports", label: "Airport database", count: airports.data?.length }, { id: "stats", label: "Statistics" }]} />

      {tab === "live" && (
        <div className="space-y-4 p-4 lg:p-6">
          <Notice>
            <span className="inline-flex items-center gap-1 font-medium"><ShieldCheck className="size-3.5" /> Privacy policy:</span> all aircraft publicly broadcasting ADS-B are shown, except those whose owners opted out of public display (FAA LADD/PIA). ATELIER OSINT shows registration and type but never owner names.
          </Notice>
          <div className="flex flex-wrap items-center gap-2">
            <Select onChange={(e) => { const r = REGIONS.find((x) => x.id === e.target.value); if (r) map?.flyTo([r.lat, r.lon], r.zoom); }} defaultValue="" aria-label="Jump to region">
              <option value="" disabled>Jump to region…</option>
              {REGIONS.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </Select>
            <Button icon={<RefreshCw className="size-4" />} onClick={() => setReq((n) => n + 1)} loading={flights.loading} disabled={tooWide}>
              Load flights for view
            </Button>
            <Button variant={auto ? "primary" : "subtle"} icon={<Timer className="size-4" />} onClick={() => setAuto((a) => !a)} disabled={tooWide}>
              Auto-refresh 30 s {auto ? "on" : "off"}
            </Button>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" className="accent-cyan-500" checked={showAirports} onChange={(e) => setShowAirports(e.target.checked)} /> Show airports
            </label>
            {flights.data && (
              <span className="ml-auto text-xs text-muted">
                Snapshot {fmtTime(flights.data.dataTime)} · {flights.data.flights.length} aircraft shown · {flights.data.hidden} opted-out aircraft hidden
              </span>
            )}
          </div>
          {tooWide && <Notice tone="warn">Zoom in to a region no wider than 60° × 40° to load traffic. This keeps requests within the free providers' limits.</Notice>}
          <Card className="overflow-hidden">
            <div className="h-[560px]">
              <IntelMap layers={layers} selected={selected} onSelect={setSelected} onView={setView} onReady={setMap} initial={{ lat: 50.5, lon: 4, zoom: 5 }} legendExtra={<AltLegend />} />
            </div>
            <SourceLine sources={[settings.flightProvider, "bundled"]} fetchedAt={flights.data?.fetchedAt} url={flights.data?.url} extra={<span>Click a flight to draw its community-reported route on the Global Map.</span>} />
          </Card>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader title="Altitude distribution" subtitle="Airline flights in view" />
              <ChartBox height={200}>
                <BarChart data={altBands}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="label" {...AXIS} />
                  <YAxis {...AXIS} allowDecimals={false} width={30} />
                  <Tooltip {...TOOLTIP} />
                  <Bar dataKey="count" name="Flights" fill="#22d3ee" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ChartBox>
            </Card>
            <Card>
              <CardHeader title="Airline designators" subtitle="First three letters of callsign" />
              {airlines.length ? <BarList rows={airlines} /> : <Empty title="No flights loaded" />}
            </Card>
            <Card>
              <CardHeader title="Aircraft registration country" subtitle={settings.flightProvider === "opensky" ? "From ICAO 24-bit address block" : "Not provided by adsb.lol"} />
              {origin.length ? <BarList rows={origin} color="#a78bfa" /> : <Empty title="No data" />}
            </Card>
          </div>
        </div>
      )}

      {tab === "airports" && <AirportDb airports={airports.data} loading={airports.loading} error={airports.error} />}

      {tab === "stats" && <AirportStats airports={airports.data} />}
    </div>
  );
}

function altColor(i: IntelItem) {
  const alt = Number((i.facts?.find((f) => f[0] === "Altitude")?.[1] ?? "").replace(/[^\d]/g, ""));
  if (!alt) return "#94a3b8";
  if (alt < 3000) return "#fbbf24";
  if (alt < 9000) return "#22d3ee";
  return "#818cf8";
}
function AltLegend() {
  return (
    <div className="mt-1 flex gap-2 text-[10px] text-dim">
      <span className="text-amber-300">● &lt;3 km</span>
      <span className="text-cyan-300">● 3–9 km</span>
      <span className="text-indigo-300">● &gt;9 km</span>
    </div>
  );
}

function AirportDb({ airports, loading, error }: { airports?: Airport[]; loading: boolean; error?: string }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [country, setCountry] = useState("");
  const [sel, setSel] = useState<Airport | null>(null);
  const [limit, setLimit] = useState(100);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (airports ?? []).filter(
      (a) => (type === "all" || a.type === type) && (!country || a.country === country.toUpperCase()) && (!s || a.name.toLowerCase().includes(s) || a.iata.toLowerCase() === s || a.icao.toLowerCase() === s || a.city.toLowerCase().includes(s)),
    );
  }, [airports, q, type, country]);
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:p-6">
      <Card className="min-w-0">
        <div className="grid gap-2 border-b border-line px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <Input value={q} onChange={(e) => { setQ(e.target.value); setLimit(100); }} placeholder="Name, city, IATA or ICAO code" aria-label="Search airports" />
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Airport type">
            <option value="all">All types</option>
            <option value="large">Large</option>
            <option value="medium">Medium</option>
            <option value="small">Small (scheduled)</option>
          </Select>
          <Input value={country} onChange={(e) => setCountry(e.target.value.slice(0, 2))} placeholder="Country (ISO-2)" className="sm:w-32" aria-label="Country code" />
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} />}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line text-[11px] uppercase tracking-wide text-dim">
              <tr>
                <th className="px-4 py-2 font-medium">Airport</th>
                <th className="px-2 py-2 font-medium">IATA</th>
                <th className="px-2 py-2 font-medium">ICAO</th>
                <th className="px-2 py-2 font-medium">City</th>
                <th className="px-2 py-2 font-medium">Country</th>
                <th className="px-2 py-2 font-medium">Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.slice(0, limit).map((a) => (
                <tr key={a.ident} onClick={() => setSel(a)} className={cx("cursor-pointer hover:bg-raised", sel?.ident === a.ident && "bg-cyan-500/8")}>
                  <td className="px-4 py-2 text-text">{a.name}</td>
                  <td className="px-2 py-2 font-mono text-cyan-300">{a.iata || "—"}</td>
                  <td className="px-2 py-2 font-mono text-muted">{a.icao || "—"}</td>
                  <td className="px-2 py-2 text-muted">{a.city}</td>
                  <td className="px-2 py-2 text-muted">{a.country}</td>
                  <td className="px-2 py-2"><Badge tone={a.type === "large" ? "cyan" : a.type === "medium" ? "info" : "muted"}>{a.type}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <div className="border-t border-line px-4 py-2 text-center">
            <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 200)}>
              Show more ({fmtNum(rows.length - limit)} remaining)
            </Button>
          </div>
        )}
        <SourceLine sources={["bundled"]} extra={<span>{fmtNum(rows.length)} matching · OurAirports snapshot</span>} />
      </Card>
      <div>{sel ? <AirportDetail a={sel} /> : <Card><Empty icon={<Plane className="size-8" />} title="Select an airport">Details, local conditions and map location appear here.</Empty></Card>}</div>
    </div>
  );
}

function AirportDetail({ a }: { a: Airport }) {
  const wx = useAsync(() => getPointForecast(a.lat, a.lon), [a.ident]);
  const item = airportToItem(a);
  return (
    <Card className="sticky top-4">
      <CardHeader title={a.name} subtitle={`${a.city}, ${a.country}`} actions={<a href={`#/map?lat=${a.lat}&lon=${a.lon}&z=11`} className="text-xs text-cyan-300 hover:underline">On map →</a>} />
      <div className="space-y-3 px-4 py-3">
        <KV rows={[["IATA / ICAO", `${a.iata || "—"} / ${a.icao || "—"}`], ["Type", a.type], ["Scheduled service", a.sched ? "Yes" : "No"], ["Elevation", a.elev !== null ? `${a.elev} ft` : "—"], ["Coordinates", `${a.lat.toFixed(4)}, ${a.lon.toFixed(4)}`], ["Region", a.region]]} />
        <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
          <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Current conditions (model)</div>
          {wx.loading && <Loading className="py-2" />}
          {wx.error && <div className="text-xs text-rose-300">{wx.error}</div>}
          {wx.data && (
            <div className="mt-1 text-[13px]">
              {WMO[wx.data.current.code] ?? "—"} · {wx.data.current.temp.toFixed(1)} °C · wind {wx.data.current.wind.toFixed(0)} km/h · {wx.data.current.pressure.toFixed(0)} hPa
              <div className="text-[11px] text-dim">Open-Meteo at {fmtTime(wx.data.current.time)}. Not an official METAR.</div>
            </div>
          )}
        </div>
        <div className="space-y-1 text-xs">
          {item.related?.map((r) => (
            <div key={r.url}><ExtLink href={r.url}>{r.label}</ExtLink></div>
          ))}
          {a.icao && <div><ExtLink href={`https://aviationweather.gov/data/metar/?ids=${a.icao}&hours=0`}>Official METAR (aviationweather.gov)</ExtLink></div>}
        </div>
      </div>
      <SourceLine sources={["bundled", "openmeteo"]} fetchedAt={wx.data?.fetchedAt} />
    </Card>
  );
}

function AirportStats({ airports }: { airports?: Airport[] }) {
  const byCountry = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of airports ?? []) if (a.type !== "small") m.set(a.country, (m.get(a.country) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 20);
  }, [airports]);
  const byContinentType = useMemo(() => {
    const t = { large: 0, medium: 0, small: 0 };
    for (const a of airports ?? []) t[a.type]++;
    return Object.entries(t).map(([label, value]) => ({ label, value }));
  }, [airports]);
  if (!airports) return <Loading />;
  return (
    <div className="grid gap-4 p-4 md:grid-cols-2 lg:p-6">
      <Card>
        <CardHeader title="Large and medium airports by country" subtitle="Top 20 (ISO-2 codes)" />
        <ChartBox height={420}>
          <BarChart data={byCountry} layout="vertical">
            <CartesianGrid {...GRID} horizontal={false} vertical />
            <XAxis type="number" {...AXIS} />
            <YAxis type="category" dataKey="label" {...AXIS} width={36} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey="value" name="Airports" fill="#38bdf8" radius={[0, 2, 2, 0]} />
          </BarChart>
        </ChartBox>
        <SourceLine sources={["bundled"]} />
      </Card>
      <Card>
        <CardHeader title="Airports by type" subtitle="Dataset scope: large, medium, and small airports with scheduled service" />
        <BarList rows={byContinentType} />
        <p className="px-4 pb-4 text-xs text-muted">
          Country-level air-passenger statistics (World Bank, from ICAO) are in each Country Profile under Transportation. The airport file is a snapshot of OurAirports; run <code className="font-mono">npm run datasets</code> to refresh it.
        </p>
        <SourceLine sources={["bundled"]} />
      </Card>
    </div>
  );
}
