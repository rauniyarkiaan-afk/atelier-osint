import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis, Tooltip, Cell } from "recharts";
import { Activity, AlertOctagon, CloudLightning, Flame, Globe2, LayoutDashboard, Newspaper, Plane, RefreshCw, Ship, Siren, Archive } from "lucide-react";
import { Badge, Button, Card, CardHeader, ErrorBox, ExtLink, Input, Loading, PageHeader, Select, SourceLine, Stat, cx } from "../components/ui";
import { AXIS, BarList, ChartBox, GRID, PALETTE, TOOLTIP } from "../components/charts";
import { IntelMap, type MapLayer } from "../components/IntelMap";
import { openSaveEvidence } from "../components/SaveEvidence";
import { useAsync } from "../lib/hooks";
import { useSettings } from "../lib/settings";
import { getQuakes, quakeToItem, getEonet, getGdacs } from "../lib/sources/events";
import { getNwsAlerts } from "../lib/sources/weather";
import { searchNews, newsTimeline, gdeltDate, NEWS_CATEGORIES } from "../lib/sources/news";
import { loadAirports } from "../lib/sources/aviation";
import { loadPorts } from "../lib/sources/geo";
import { ago, fmtNum, fmtTime } from "../lib/net";
import type { IntelItem } from "../lib/types";

export default function Overview() {
  const settings = useSettings();
  const [tick, setTick] = useState(0);
  const quakes = useAsync(() => getQuakes("2.5_day"), [tick]);
  const sig = useAsync(() => getQuakes("significant_month"), [tick]);
  const eonet = useAsync(() => getEonet(30), [tick]);
  const gdacs = useAsync(() => getGdacs(), [tick]);
  const nws = useAsync(() => getNwsAlerts(), [tick]);
  const world = NEWS_CATEGORIES[0];
  const headlines = useAsync(() => searchNews({ query: world.query, timespan: "24h", max: 40, language: "english", sort: "hybridrel" }), [tick]);
  const disasterVol = useAsync(() => newsTimeline({ query: NEWS_CATEGORIES[1].query, timespan: "3d", language: "english" }), [tick]);
  const airports = useAsync(() => loadAirports(), []);
  const ports = useAsync(() => loadPorts(), []);

  const [timelineFilter, setTimelineFilter] = useState("all");
  const [timelineSearch, setTimelineSearch] = useState("");
  const [selected, setSelected] = useState<IntelItem | null>(null);

  const q24 = quakes.data?.quakes ?? [];
  const perHour = useMemo(() => {
    const now = Date.now();
    const bins = Array.from({ length: 24 }, (_, i) => ({ h: i, label: `-${23 - i}h`, count: 0 }));
    for (const q of q24) {
      const idx = 23 - Math.floor((now - q.time) / 3600_000);
      if (idx >= 0 && idx < 24) bins[idx].count++;
    }
    return bins;
  }, [q24]);
  const magDist = useMemo(() => {
    const b = [2.5, 3, 4, 5, 6, 7].map((m, i, a) => ({ label: i === a.length - 1 ? `${m}+` : `${m}–${a[i + 1]}`, min: m, max: a[i + 1] ?? 99, count: 0 }));
    for (const q of q24) { const bin = b.find((x) => q.mag >= x.min && q.mag < x.max); if (bin) bin.count++; }
    return b;
  }, [q24]);
  const eonetCats = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of eonet.data?.items ?? []) m.set(e.category ?? "Other", (m.get(e.category ?? "Other") ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [eonet.data]);
  const gdacsLevels = useMemo(() => {
    const items = gdacs.data?.items ?? [];
    return { red: items.filter((i) => i.severity === 1).length, orange: items.filter((i) => i.severity === 0.65).length, total: items.length };
  }, [gdacs.data]);
  const gdacsByType = useMemo(() => {
    const m = new Map<string, { label: string; red: number; orange: number; green: number }>();
    for (const i of gdacs.data?.items ?? []) {
      const k = i.category ?? "Other";
      const r = m.get(k) ?? { label: k, red: 0, orange: 0, green: 0 };
      if (i.severity === 1) r.red++;
      else if (i.severity === 0.65) r.orange++;
      else r.green++;
      m.set(k, r);
    }
    return [...m.values()];
  }, [gdacs.data]);
  const nwsTop = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of nws.data?.alerts ?? []) m.set(a.event, (m.get(a.event) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
  }, [nws.data]);
  const nwsSevere = (nws.data?.alerts ?? []).filter((a) => a.severity === "Extreme" || a.severity === "Severe").length;
  const newsByCountry = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of headlines.data?.articles ?? []) if (a.sourcecountry) m.set(a.sourcecountry, (m.get(a.sourcecountry) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
  }, [headlines.data]);

  // Unified event timeline
  const timeline = useMemo(() => {
    const rows: { t: number; type: string; title: string; url?: string; source: string; tone: "bad" | "warn" | "info" | "cyan" }[] = [];
    for (const q of sig.data?.quakes ?? []) rows.push({ t: q.time, type: "Earthquake", title: `M${q.mag.toFixed(1)} — ${q.place}`, url: q.url, source: "USGS", tone: q.mag >= 6 ? "bad" : "warn" });
    for (const q of q24.filter((x) => x.mag >= 4.5)) if (!rows.some((r) => r.url === q.url)) rows.push({ t: q.time, type: "Earthquake", title: `M${q.mag.toFixed(1)} — ${q.place}`, url: q.url, source: "USGS", tone: "warn" });
    for (const g of gdacs.data?.items ?? []) if ((g.severity ?? 0) >= 0.65) rows.push({ t: Date.parse(String(g.updated ?? g.eventTime)), type: g.category ?? "Disaster", title: g.name, url: g.sourceUrl, source: "GDACS", tone: g.severity === 1 ? "bad" : "warn" });
    for (const e of eonet.data?.items ?? []) rows.push({ t: Date.parse(String(e.updated)), type: e.category ?? "Natural event", title: e.name, url: e.sourceUrl, source: "NASA EONET", tone: "info" });
    return rows.filter((r) => Number.isFinite(r.t)).sort((a, b) => b.t - a.t);
  }, [sig.data, q24, gdacs.data, eonet.data]);
  const timelineTypes = useMemo(() => [...new Set(timeline.map((r) => r.type))].sort(), [timeline]);
  const timelineShown = timeline.filter((r) => (timelineFilter === "all" || r.type === timelineFilter) && (!timelineSearch || r.title.toLowerCase().includes(timelineSearch.toLowerCase()))).slice(0, 60);

  const mapLayers: MapLayer[] = useMemo(
    () => [
      { id: "q", label: "Earthquakes M2.5+ (24 h)", color: "#f97316", visible: true, items: q24.map(quakeToItem), loading: quakes.loading, error: quakes.error, radius: (i) => 2.5 + (i.severity ?? 0) * 9 },
      { id: "g", label: "GDACS alerts", color: "#ef4444", visible: true, items: gdacs.data?.items ?? [], loading: gdacs.loading, error: gdacs.error, radius: (i) => 4 + (i.severity ?? 0) * 5, colorFor: (i) => ((i.severity ?? 0) >= 1 ? "#ef4444" : (i.severity ?? 0) >= 0.6 ? "#fb923c" : "#4ade80") },
      { id: "e", label: "NASA EONET events", color: "#facc15", visible: true, items: eonet.data?.items ?? [], loading: eonet.loading, error: eonet.error, radius: () => 4 },
    ],
    [q24, quakes.loading, quakes.error, gdacs.data, gdacs.loading, gdacs.error, eonet.data, eonet.loading, eonet.error],
  );

  return (
    <div>
      <PageHeader
        icon={<LayoutDashboard className="size-5" />}
        title="World Intelligence Overview"
        subtitle="Live public hazard feeds, news coverage and reference data. Every panel names its source and retrieval time; feeds that fail are shown as unavailable, never filled in."
        actions={
          <Button icon={<RefreshCw className="size-4" />} onClick={() => setTick((t) => t + 1)} loading={quakes.loading || eonet.loading}>
            Refresh all
          </Button>
        }
      />
      <div className="space-y-4 p-4 lg:p-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Quakes M2.5+ · 24h" icon={<Activity className="size-3.5" />} loading={quakes.loading && !quakes.data} value={quakes.error ? "—" : fmtNum(q24.length)} sub={quakes.error ? "USGS unavailable" : `Largest M${Math.max(0, ...q24.map((q) => q.mag)).toFixed(1)}`} tone="warn" />
          <Stat label="Significant quakes · 30d" icon={<AlertOctagon className="size-3.5" />} loading={sig.loading && !sig.data} value={sig.error ? "—" : fmtNum(sig.data?.quakes.length)} sub="USGS significance ≥ 600" tone="bad" />
          <Stat label="Open natural events" icon={<Flame className="size-3.5" />} loading={eonet.loading && !eonet.data} value={eonet.error ? "—" : fmtNum(eonet.data?.items.length)} sub="NASA EONET, updated ≤ 30d" />
          <Stat label="GDACS red / orange" icon={<Siren className="size-3.5" />} loading={gdacs.loading && !gdacs.data} value={gdacs.error ? "—" : `${gdacsLevels.red} / ${gdacsLevels.orange}`} sub={gdacs.error ? "GDACS unavailable" : `${gdacsLevels.total} current events`} tone="bad" />
          <Stat label="US weather alerts" icon={<CloudLightning className="size-3.5" />} loading={nws.loading && !nws.data} value={nws.error ? "—" : fmtNum(nws.data?.alerts.length)} sub={nws.error ? "NWS unavailable" : `${nwsSevere} severe or extreme`} tone="warn" />
          <Stat label="World headlines · 24h" icon={<Newspaper className="size-3.5" />} loading={headlines.loading && !headlines.data} value={headlines.error ? "—" : fmtNum(headlines.data?.articles.length)} sub="GDELT sample (max 40)" tone="ok" />
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="overflow-hidden xl:col-span-2">
            <CardHeader icon={<Globe2 className="size-4" />} title="Hazard map" subtitle="Earthquakes (24 h), GDACS alerts and NASA EONET events. Click a marker for its source card." actions={<a href="#/map" className="text-xs text-cyan-300 hover:underline">Open full map →</a>} />
            <div className="h-[420px]">
              <IntelMap layers={mapLayers} selected={selected} onSelect={setSelected} initial={{ lat: 20, lon: 10, zoom: 2 }} showSearch={false} />
            </div>
            <SourceLine sources={["usgs", "gdacs", "eonet"]} fetchedAt={quakes.data?.fetchedAt} />
          </Card>

          <Card className="flex flex-col">
            <CardHeader icon={<Newspaper className="size-4" />} title="Latest international news" subtitle={`GDELT query: ${world.label}`} actions={<a href="#/news" className="text-xs text-cyan-300 hover:underline">All news →</a>} />
            {headlines.loading && !headlines.data && <Loading label="Querying GDELT…" />}
            {headlines.error && <ErrorBox error={headlines.error} onRetry={headlines.reload} />}
            <ul className="max-h-[420px] flex-1 divide-y divide-line overflow-y-auto">
              {(headlines.data?.articles ?? []).slice(0, 18).map((a) => (
                <li key={a.url} className="group px-4 py-2.5">
                  <a href={a.url} target="_blank" rel="noreferrer" className="text-[13px] leading-snug text-text hover:text-cyan-200">
                    {a.title}
                  </a>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-dim">
                    <span>{a.domain}</span>
                    <span>·</span>
                    <span>{a.sourcecountry}</span>
                    <span>·</span>
                    <span title={fmtTime(gdeltDate(a.seendate))}>{ago(gdeltDate(a.seendate))}</span>
                    <button onClick={() => openSaveEvidence({ title: a.title, kind: "article", source: a.domain, url: a.url, eventDate: new Date(gdeltDate(a.seendate)).toISOString().slice(0, 10), description: `News article indexed by GDELT (${a.sourcecountry}, ${a.language}). Not independently verified.` })} className="ml-auto opacity-0 transition-opacity hover:text-cyan-300 group-hover:opacity-100" title="Save to evidence">
                      <Archive className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <SourceLine sources={["gdelt"]} fetchedAt={headlines.data?.fetchedAt} url={headlines.data?.url} />
          </Card>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader title="Earthquakes per hour" subtitle="M2.5+, last 24 hours" />
            {quakes.error ? (
              <ErrorBox error={quakes.error} onRetry={quakes.reload} />
            ) : (
              <ChartBox>
                <BarChart data={perHour}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="label" {...AXIS} interval={5} />
                  <YAxis {...AXIS} allowDecimals={false} width={28} />
                  <Tooltip {...TOOLTIP} />
                  <Bar dataKey="count" name="Earthquakes" fill="#f97316" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ChartBox>
            )}
            <SourceLine sources={["usgs"]} fetchedAt={quakes.data?.fetchedAt} url={quakes.data?.url} />
          </Card>
          <Card>
            <CardHeader title="Magnitude distribution" subtitle="Last 24 hours" />
            <ChartBox>
              <BarChart data={magDist}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} />
                <YAxis {...AXIS} allowDecimals={false} width={28} />
                <Tooltip {...TOOLTIP} />
                <Bar dataKey="count" name="Earthquakes" radius={[2, 2, 0, 0]}>
                  {magDist.map((_, i) => (
                    <Cell key={i} fill={["#fde047", "#fbbf24", "#fb923c", "#f97316", "#ef4444", "#b91c1c"][i]} />
                  ))}
                </Bar>
              </BarChart>
            </ChartBox>
            <SourceLine sources={["usgs"]} fetchedAt={quakes.data?.fetchedAt} />
          </Card>
          <Card>
            <CardHeader title="GDACS alerts by type" subtitle="Current events, by alert level" />
            {gdacs.error ? (
              <ErrorBox error={gdacs.error} onRetry={gdacs.reload} />
            ) : (
              <ChartBox>
                <BarChart data={gdacsByType} layout="vertical">
                  <CartesianGrid {...GRID} horizontal={false} vertical />
                  <XAxis type="number" {...AXIS} allowDecimals={false} />
                  <YAxis type="category" dataKey="label" {...AXIS} width={92} />
                  <Tooltip {...TOOLTIP} />
                  <Bar dataKey="red" stackId="a" name="Red" fill="#ef4444" />
                  <Bar dataKey="orange" stackId="a" name="Orange" fill="#fb923c" />
                  <Bar dataKey="green" stackId="a" name="Green" fill="#4ade80" />
                </BarChart>
              </ChartBox>
            )}
            <SourceLine sources={["gdacs"]} fetchedAt={gdacs.data?.fetchedAt} url={gdacs.data?.url} />
          </Card>
          <Card>
            <CardHeader title="Disaster news coverage" subtitle="Articles per 15 min matching disaster terms, 3 days" />
            {disasterVol.error ? (
              <ErrorBox error={disasterVol.error} onRetry={disasterVol.reload} />
            ) : disasterVol.loading && !disasterVol.data ? (
              <Loading />
            ) : (
              <ChartBox>
                <LineChart data={(disasterVol.data?.points ?? []).map((p) => ({ ...p, label: new Date(p.t).toISOString().slice(5, 13).replace("T", " ") + "h" }))}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="label" {...AXIS} interval="preserveStartEnd" minTickGap={40} />
                  <YAxis {...AXIS} width={36} />
                  <Tooltip {...TOOLTIP} />
                  <Line dataKey="value" name="Articles" stroke="#a78bfa" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ChartBox>
            )}
            <SourceLine sources={["gdelt"]} fetchedAt={disasterVol.data?.fetchedAt} url={disasterVol.data?.url} />
          </Card>
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader
              title="Event timeline"
              subtitle="Significant earthquakes (30 d), M4.5+ (24 h), GDACS orange/red alerts and EONET updates — newest first"
              actions={
                <div className="flex gap-2">
                  <Input value={timelineSearch} onChange={(e) => setTimelineSearch(e.target.value)} placeholder="Filter…" className="h-8 w-36 text-xs" aria-label="Filter timeline" />
                  <Select value={timelineFilter} onChange={(e) => setTimelineFilter(e.target.value)} className="h-8 text-xs">
                    <option value="all">All types</option>
                    {timelineTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Select>
                </div>
              }
            />
            <ol className="max-h-[420px] overflow-y-auto px-4 py-3">
              {timelineShown.length === 0 && <li className="py-6 text-center text-xs text-muted">{sig.loading || eonet.loading ? "Loading…" : "No events match."}</li>}
              {timelineShown.map((r, i) => (
                <li key={i} className="relative border-l border-line-2 pb-3 pl-4 last:pb-0">
                  <span className={cx("absolute -left-[5px] top-1.5 size-2.5 rounded-full", r.tone === "bad" ? "bg-rose-400" : r.tone === "warn" ? "bg-amber-400" : "bg-sky-400")} />
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-dim">
                    <span className="font-mono">{fmtTime(r.t)}</span>
                    <Badge tone={r.tone}>{r.type}</Badge>
                    <span>{r.source}</span>
                  </div>
                  <div className="mt-0.5 text-[13px] text-text">{r.url ? <ExtLink href={r.url}>{r.title}</ExtLink> : r.title}</div>
                </li>
              ))}
            </ol>
            <SourceLine sources={["usgs", "gdacs", "eonet"]} fetchedAt={sig.data?.fetchedAt} />
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader title="Natural events by category" subtitle="NASA EONET, open events" />
              {eonet.error ? <ErrorBox error={eonet.error} onRetry={eonet.reload} /> : <BarList rows={eonetCats} color="#facc15" />}
              <SourceLine sources={["eonet"]} fetchedAt={eonet.data?.fetchedAt} url={eonet.data?.url} />
            </Card>
            <Card>
              <CardHeader title="Top US weather alert types" subtitle="Active NWS alerts" />
              {nws.error ? <ErrorBox error={nws.error} onRetry={nws.reload} /> : <BarList rows={nwsTop} color="#f43f5e" />}
              <SourceLine sources={["nws"]} fetchedAt={nws.data?.fetchedAt} />
            </Card>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader icon={<Newspaper className="size-4" />} title="Headlines by source country" subtitle="Publisher country, not event location" />
            <BarList rows={newsByCountry} color="#34d399" />
            <SourceLine sources={["gdelt"]} fetchedAt={headlines.data?.fetchedAt} />
          </Card>
          <Card>
            <CardHeader icon={<Plane className="size-4" />} title="Aviation overview" actions={<a href="#/aviation" className="text-xs text-cyan-300 hover:underline">Open →</a>} />
            <div className="grid grid-cols-2 gap-3 px-4 py-3 text-center">
              <MiniStat label="Large airports" value={airports.data?.filter((a) => a.type === "large").length} />
              <MiniStat label="Medium airports" value={airports.data?.filter((a) => a.type === "medium").length} />
              <MiniStat label="Scheduled service" value={airports.data?.filter((a) => a.sched).length} />
              <MiniStat label="Countries" value={airports.data ? new Set(airports.data.map((a) => a.country)).size : undefined} />
            </div>
            <p className="px-4 pb-3 text-[11px] text-dim">Live airline traffic loads per region on the Aviation page (OpenSky or adsb.lol, {settings.flightProvider} selected).</p>
            <SourceLine sources={["bundled"]} />
          </Card>
          <Card>
            <CardHeader icon={<Ship className="size-4" />} title="Maritime overview" actions={<a href="#/maritime" className="text-xs text-cyan-300 hover:underline">Open →</a>} />
            <div className="grid grid-cols-2 gap-3 px-4 py-3 text-center">
              <MiniStat label="Ports in dataset" value={ports.data?.length} />
              <MiniStat label="Port countries" value={ports.data ? new Set(ports.data.map((p) => p.iso3).filter(Boolean)).size : undefined} />
            </div>
            <p className="px-4 pb-3 text-[11px] text-dim">Vessel positions are collected on demand from terrestrial AIS when the server has an AISStream key.</p>
            <SourceLine sources={["bundled"]} />
          </Card>
          <Card>
            <CardHeader icon={<Globe2 className="size-4" />} title="Country information" actions={<a href="#/countries" className="text-xs text-cyan-300 hover:underline">All countries →</a>} />
            <CountryJump />
            <SourceLine sources={["restcountries", "worldbank"]} />
          </Card>
        </div>

        <Card>
          <CardHeader title="News by category" subtitle="Jump to a pre-built GDELT query" />
          <div className="flex flex-wrap gap-2 px-4 py-3">
            {NEWS_CATEGORIES.map((c, i) => (
              <a key={c.id} href={`#/news?cat=${c.id}`} className="rounded-md border border-line-2 px-3 py-1.5 text-xs text-text hover:border-cyan-500/50 hover:bg-raised" style={{ borderLeft: `3px solid ${PALETTE[i % PALETTE.length]}` }}>
                {c.label}
              </a>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value?: number }) {
  return (
    <div className="rounded-md border border-line bg-panel-2 py-2">
      <div className="font-mono text-lg text-cyan-300">{value === undefined ? "…" : fmtNum(value)}</div>
      <div className="text-[10px] uppercase tracking-wide text-dim">{label}</div>
    </div>
  );
}

function CountryJump() {
  const [q, setQ] = useState("");
  const list = useAsync(() => import("../lib/sources/countries").then((m) => m.listCountries()), []);
  const matches = q.length > 1 ? (list.data?.countries ?? []).filter((c) => c.name.common.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : [];
  return (
    <div className="px-4 py-3">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a country…" aria-label="Find a country" />
      {list.error && <div className="mt-2 text-xs text-rose-300">{list.error}</div>}
      <ul className="mt-2 space-y-1">
        {matches.map((c) => (
          <li key={c.cca3}>
            <a href={`#/countries/${c.cca3}`} className="flex items-center gap-2 rounded px-2 py-1 text-[13px] hover:bg-raised">
              <img src={c.flags.svg} alt="" className="h-3.5 w-5 rounded-sm object-cover" />
              {c.name.common}
              <span className="ml-auto text-[11px] text-dim">{c.region}</span>
            </a>
          </li>
        ))}
      </ul>
      {!q && <p className="mt-2 text-[11px] text-dim">{list.data ? `${list.data.countries.length} country profiles available.` : list.loading ? "Loading list…" : ""}</p>}
    </div>
  );
}
