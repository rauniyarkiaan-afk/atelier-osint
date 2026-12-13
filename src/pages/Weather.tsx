import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";
import { CloudSun, MapPin, Wind } from "lucide-react";
import { Badge, Card, CardHeader, Checkbox, Empty, ErrorBox, ExtLink, Input, Loading, PageHeader, Select, SourceLine, Tabs, cx } from "../components/ui";
import { AXIS, BarList, ChartBox, GRID, TOOLTIP } from "../components/charts";
import { IntelMap, type MapLayer } from "../components/IntelMap";
import { useAsync } from "../lib/hooks";
import { getCityWeather, cityWeatherToItem, getNwsAlerts, nwsToItem, getRadarTiles, getPointForecast, gibsUrl, GIBS_LAYERS, WMO } from "../lib/sources/weather";
import { getGdacs, getEonet } from "../lib/sources/events";
import { loadCities } from "../lib/sources/geo";
import { fmtTime, ago } from "../lib/net";
import type { TileOverlay } from "../lib/basemaps";
import type { IntelItem } from "../lib/types";

export default function Weather() {
  const [tab, setTab] = useState<"map" | "alerts" | "cities">("map");
  const [radarOn, setRadarOn] = useState(true);
  const [precipOn, setPrecipOn] = useState(false);
  const [cloudsOn, setCloudsOn] = useState(false);
  const [lstOn, setLstOn] = useState(false);
  const [citiesOn, setCitiesOn] = useState(true);
  const [nwsOn, setNwsOn] = useState(true);
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);
  const [selected, setSelected] = useState<IntelItem | null>(null);

  const cities = useAsync(async () => getCityWeather(await loadCities()), []);
  const nws = useAsync(() => getNwsAlerts(), []);
  const radar = useAsync(() => getRadarTiles(), [], { enabled: radarOn });
  const gdacs = useAsync(() => getGdacs(), []);
  const eonet = useAsync(() => getEonet(14), []);
  const fc = useAsync(() => getPointForecast(point!.lat, point!.lon), [point?.lat, point?.lon], { enabled: !!point });

  const layers: MapLayer[] = useMemo(
    () => [
      { id: "cities", label: "City conditions (model)", color: "#93c5fd", visible: citiesOn, items: (cities.data?.cities ?? []).map(cityWeatherToItem), loading: cities.loading, error: cities.error, radius: () => 5, colorFor: (i) => tempColor(i) },
      { id: "nws", label: "US alerts (NWS)", color: "#f43f5e", visible: nwsOn, items: (nws.data?.alerts ?? []).map(nwsToItem).filter((x): x is IntelItem => !!x), loading: nws.loading, error: nws.error, drawGeometry: true, radius: () => 2.5, colorFor: (i) => ((i.severity ?? 0) >= 0.75 ? "#f43f5e" : (i.severity ?? 0) >= 0.5 ? "#fb923c" : "#facc15") },
      { id: "storms", label: "Storms & cyclones (GDACS/EONET)", color: "#a78bfa", visible: true, items: [...(gdacs.data?.items ?? []).filter((i) => i.category === "Tropical cyclone" || i.category === "Flood" || i.category === "Drought"), ...(eonet.data?.items ?? []).filter((i) => i.category === "Severe Storms")], loading: gdacs.loading, radius: () => 6 },
    ],
    [cities.data, cities.loading, cities.error, nws.data, nws.loading, nws.error, gdacs.data, gdacs.loading, eonet.data, citiesOn, nwsOn],
  );
  const overlays: TileOverlay[] = useMemo(() => {
    const o: TileOverlay[] = [];
    if (cloudsOn) o.push({ id: "clouds", label: GIBS_LAYERS.truecolor.label, url: gibsUrl("truecolor"), attribution: "NASA GIBS", opacity: 0.6, maxNativeZoom: 9 });
    if (lstOn) o.push({ id: "lst", label: GIBS_LAYERS.lst.label, url: gibsUrl("lst", new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10)), attribution: "NASA GIBS / MODIS", opacity: 0.65, maxNativeZoom: 7 });
    if (precipOn) o.push({ id: "precip", label: GIBS_LAYERS.precip.label, url: gibsUrl("precip"), attribution: "NASA GIBS / GPM IMERG", opacity: 0.75, maxNativeZoom: 6 });
    if (radarOn && radar.data) o.push({ id: "radar", label: `Radar ${new Date(radar.data.time).toISOString().slice(11, 16)} UTC`, url: radar.data.url, attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>', opacity: 0.7, maxNativeZoom: 7, zIndex: 350 });
    return o;
  }, [cloudsOn, lstOn, precipOn, radarOn, radar.data]);

  return (
    <div>
      <PageHeader icon={<CloudSun className="size-5" />} title="Weather Intelligence" subtitle="Radar and satellite imagery, model-based conditions, and official alerts. Model output is labelled as such and is not a substitute for national meteorological warnings." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "map", label: "Weather map" }, { id: "alerts", label: "Alerts & storms", count: (nws.data?.alerts.length ?? 0) + (gdacs.data?.items.filter((i) => i.category === "Tropical cyclone").length ?? 0) }, { id: "cities", label: "City conditions" }]} />
      {tab === "map" && (
        <div className="grid gap-4 p-4 lg:p-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
              <Checkbox checked={radarOn} onChange={setRadarOn} label="Radar (RainViewer)" />
              <Checkbox checked={precipOn} onChange={setPrecipOn} label="Global precipitation (IMERG)" />
              <Checkbox checked={cloudsOn} onChange={setCloudsOn} label="Satellite clouds (VIIRS daily)" />
              <Checkbox checked={lstOn} onChange={setLstOn} label="Land surface temp." />
              <Checkbox checked={citiesOn} onChange={setCitiesOn} label="City conditions" />
              <Checkbox checked={nwsOn} onChange={setNwsOn} label="US alerts" />
            </div>
            <div className="h-[560px]">
              <IntelMap layers={layers} tileOverlays={overlays} selected={selected} onSelect={setSelected} onMapClick={(lat, lon) => setPoint({ lat, lon })} initial={{ lat: 30, lon: -20, zoom: 3 }} />
            </div>
            <SourceLine sources={["openmeteo", "rainviewer", "gibs", "nws", "gdacs"]} fetchedAt={cities.data?.fetchedAt} extra={radar.error ? <span className="text-rose-300">Radar unavailable: {radar.error}</span> : <span>Click anywhere on the map for a point forecast.</span>} />
          </Card>
          <Card className="flex flex-col">
            <CardHeader icon={<MapPin className="size-4" />} title="Point forecast" subtitle={point ? `${point.lat.toFixed(3)}, ${point.lon.toFixed(3)}` : "Click the map to choose a location"} />
            {!point && <Empty icon={<MapPin className="size-8" />} title="No location selected">Click on the map to load a 72-hour and 7-day model forecast.</Empty>}
            {fc.loading && <Loading />}
            {fc.error && <ErrorBox error={fc.error} onRetry={fc.reload} />}
            {fc.data && (
              <div className="flex-1 space-y-3 px-1 pb-2">
                <div className="px-3 pt-3 text-[13px]">
                  <div className="text-2xl font-mono text-cyan-300">{fc.data.current.temp.toFixed(1)} °C</div>
                  <div className="text-text">{WMO[fc.data.current.code]} · humidity {fc.data.current.humidity}% · {fc.data.current.pressure.toFixed(0)} hPa</div>
                  <div className="text-[11px] text-dim">Model analysis at {fmtTime(fc.data.current.time)} · grid elevation {fc.data.elevation} m</div>
                </div>
                <ChartBox height={190}>
                  <ComposedChart data={fc.data.hourly.map((h) => ({ ...h, label: h.time.slice(5, 13).replace("T", " ") + "h" }))}>
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="label" {...AXIS} minTickGap={40} />
                    <YAxis yAxisId="t" {...AXIS} width={30} />
                    <YAxis yAxisId="p" orientation="right" {...AXIS} width={26} />
                    <Tooltip {...TOOLTIP} />
                    <Bar yAxisId="p" dataKey="precip" name="Precip. mm" fill="#3b82f6" />
                    <Line yAxisId="t" dataKey="temp" name="Temp °C" stroke="#fbbf24" dot={false} strokeWidth={1.6} />
                  </ComposedChart>
                </ChartBox>
                <table className="w-full text-[12px]">
                  <thead className="text-[10px] uppercase text-dim">
                    <tr><th className="px-3 text-left font-medium">Day (UTC)</th><th className="text-left font-medium">Conditions</th><th className="text-right font-medium">Min/Max</th><th className="px-3 text-right font-medium">Rain</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {fc.data.daily.map((d) => (
                      <tr key={d.date}>
                        <td className="px-3 py-1.5 text-muted">{d.date.slice(5)}</td>
                        <td className="truncate text-text">{WMO[d.code] ?? d.code}</td>
                        <td className="text-right font-mono">{d.min.toFixed(0)}/{d.max.toFixed(0)}°</td>
                        <td className="px-3 text-right font-mono text-sky-300">{d.precip.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <SourceLine sources={["openmeteo"]} fetchedAt={fc.data?.fetchedAt} url={fc.data?.url} />
          </Card>
        </div>
      )}
      {tab === "alerts" && <Alerts nws={nws} gdacs={gdacs.data?.items ?? []} storms={eonet.data?.items.filter((i) => i.category === "Severe Storms") ?? []} />}
      {tab === "cities" && <Cities data={cities.data} loading={cities.loading} error={cities.error} />}
    </div>
  );
}

function tempColor(i: IntelItem) {
  const t = Number((i.facts?.[0]?.[1] ?? "").replace(/[^\d.-]/g, ""));
  if (t <= 0) return "#93c5fd";
  if (t <= 10) return "#67e8f9";
  if (t <= 20) return "#86efac";
  if (t <= 28) return "#fde047";
  if (t <= 35) return "#fb923c";
  return "#ef4444";
}

function Alerts({ nws, gdacs, storms }: { nws: ReturnType<typeof useAsync<Awaited<ReturnType<typeof getNwsAlerts>>>>; gdacs: IntelItem[]; storms: IntelItem[] }) {
  const [sev, setSev] = useState("all");
  const [q, setQ] = useState("");
  const alerts = (nws.data?.alerts ?? []).filter((a) => (sev === "all" || a.severity === sev) && (!q || (a.event + a.areaDesc + a.headline).toLowerCase().includes(q.toLowerCase())));
  const cyclones = gdacs.filter((i) => i.category === "Tropical cyclone" || i.category === "Flood" || i.category === "Drought");
  return (
    <div className="grid gap-4 p-4 lg:p-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <Card>
        <CardHeader
          title={`US National Weather Service alerts (${alerts.length})`}
          subtitle="Official watches, warnings and advisories. US and territories only."
          actions={
            <>
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by event or area" className="h-8 w-48 text-xs" aria-label="Filter alerts" />
              <Select value={sev} onChange={(e) => setSev(e.target.value)} className="h-8 text-xs" aria-label="Severity">
                <option value="all">All severities</option>
                {["Extreme", "Severe", "Moderate", "Minor", "Unknown"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </>
          }
        />
        {nws.loading && !nws.data && <Loading />}
        {nws.error && <ErrorBox error={nws.error} onRetry={nws.reload} />}
        <ul className="max-h-[680px] divide-y divide-line overflow-y-auto">
          {alerts.slice(0, 300).map((a) => (
            <li key={a.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.severity === "Extreme" || a.severity === "Severe" ? "bad" : a.severity === "Moderate" ? "warn" : "muted"}>{a.severity}</Badge>
                <span className="font-medium text-text">{a.event}</span>
                <span className="text-[11px] text-dim">{a.urgency} · {a.certainty}</span>
              </div>
              <div className="mt-1 text-[12px] text-muted">{a.areaDesc.slice(0, 220)}</div>
              <div className="mt-1 text-[11px] text-dim">
                Issued {fmtTime(a.sent)} ({ago(a.sent)}) · expires {fmtTime(a.expires)} · {a.sender} · <ExtLink href={a.id}>Official alert</ExtLink>
              </div>
            </li>
          ))}
        </ul>
        <SourceLine sources={["nws"]} fetchedAt={nws.data?.fetchedAt} url={nws.data?.url} />
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader icon={<Wind className="size-4" />} title="Cyclones, floods & drought" subtitle="GDACS global alerts" />
          {cyclones.length === 0 ? <Empty title="No current GDACS cyclone, flood or drought events" /> : (
            <ul className="divide-y divide-line">
              {cyclones.map((c) => (
                <li key={c.id} className="px-4 py-2.5 text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className={cx("size-2 rounded-full", c.severity === 1 ? "bg-rose-400" : c.severity === 0.65 ? "bg-orange-400" : "bg-emerald-400")} />
                    <span className="text-text">{c.name}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-dim">{c.category} · {c.facts?.find((f) => f[0] === "Countries")?.[1]} · {c.sourceUrl && <ExtLink href={c.sourceUrl}>GDACS report</ExtLink>}</div>
                </li>
              ))}
            </ul>
          )}
          <SourceLine sources={["gdacs"]} />
        </Card>
        <Card>
          <CardHeader title="Severe storms" subtitle="NASA EONET, last 14 days" />
          {storms.length === 0 ? <Empty title="No open severe-storm events" /> : <ul className="divide-y divide-line">{storms.map((s) => (<li key={s.id} className="px-4 py-2 text-[13px]"><div className="text-text">{s.name}</div><div className="text-[11px] text-dim">Last update {fmtTime(s.updated)} · {s.sourceUrl && <ExtLink href={s.sourceUrl}>Source</ExtLink>}</div></li>))}</ul>}
          <SourceLine sources={["eonet"]} />
        </Card>
      </div>
    </div>
  );
}

function Cities({ data, loading, error }: { data?: Awaited<ReturnType<typeof getCityWeather>>; loading: boolean; error?: string }) {
  const [q, setQ] = useState("");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const cs = data?.cities ?? [];
  const hottest = [...cs].sort((a, b) => b.temp - a.temp).slice(0, 10);
  const coldest = [...cs].sort((a, b) => a.temp - b.temp).slice(0, 10);
  const windiest = [...cs].sort((a, b) => b.gusts - a.gusts).slice(0, 10);
  const wet = [...cs].filter((c) => c.precip > 0).sort((a, b) => b.precip - a.precip).slice(0, 10);
  const shown = cs.filter((c) => !q || (c.name + c.country).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader title="Hottest now" subtitle="°C" /><BarList rows={hottest.map((c) => ({ label: `${c.name}, ${c.country}`, value: c.temp }))} color="#fb923c" format={(n) => n.toFixed(1)} /></Card>
        <Card><CardHeader title="Coldest now" subtitle="°C" /><BarList rows={coldest.map((c) => ({ label: `${c.name}, ${c.country}`, value: Math.max(0.1, (hottest[0]?.temp ?? 40) - c.temp), display: c.temp.toFixed(1) }))} color="#93c5fd" /></Card>
        <Card><CardHeader title="Strongest gusts" subtitle="km/h" /><BarList rows={windiest.map((c) => ({ label: `${c.name}, ${c.country}`, value: c.gusts }))} color="#a78bfa" format={(n) => n.toFixed(0)} /></Card>
        <Card><CardHeader title="Precipitation now" subtitle="mm, last hour" />{wet.length ? <BarList rows={wet.map((c) => ({ label: `${c.name}, ${c.country}`, value: c.precip }))} color="#3b82f6" format={(n) => n.toFixed(1)} /> : <Empty title="No precipitation in sampled cities" />}</Card>
      </div>
      <Card>
        <CardHeader title={`All sampled cities (${cs.length})`} subtitle="Largest cities and national capitals; Open-Meteo model analysis" actions={<Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" className="h-8 w-40 text-xs" aria-label="Filter cities" />} />
        <div className="max-h-[520px] overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-panel text-[11px] uppercase tracking-wide text-dim">
              <tr><th className="px-4 py-2 text-left font-medium">City</th><th className="px-2 text-left font-medium">Conditions</th><th className="px-2 text-right font-medium">Temp</th><th className="px-2 text-right font-medium">Wind</th><th className="px-4 text-right font-medium">Cloud</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((c) => (
                <tr key={c.name + c.iso3}>
                  <td className="px-4 py-1.5 text-text">{c.name}<span className="text-dim">, {c.country}</span></td>
                  <td className="px-2 text-muted">{WMO[c.code]}</td>
                  <td className="px-2 text-right font-mono">{c.temp.toFixed(1)}°</td>
                  <td className="px-2 text-right font-mono">{c.wind.toFixed(0)}</td>
                  <td className="px-4 text-right font-mono text-muted">{c.cloud}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <SourceLine sources={["openmeteo", "bundled"]} fetchedAt={data?.fetchedAt} />
      </Card>
    </div>
  );
}
