import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { ArrowLeft, Bot, Flag, Globe2, Newspaper, Share2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, ExtLink, Input, KV, Loading, PageHeader, Select, SourceLine, toast } from "../components/ui";
import { AXIS, BarList, ChartBox, GRID, TOOLTIP } from "../components/charts";
import { useAsync, useHashRoute } from "../lib/hooks";
import { listCountries, getCountry, worldBank, wikidataCountry, wikiSummary, WB_INDICATORS, type IndicatorKey, type Series } from "../lib/sources/countries";
import { searchNews, gdeltDate } from "../lib/sources/news";
import { getQuakes, getGdacs, getEonet } from "../lib/sources/events";
import { loadCountryShapes, bboxOf, loadPorts } from "../lib/sources/geo";
import { loadAirports } from "../lib/sources/aviation";
import { ago, fmtCompact, fmtNum, fmtTime } from "../lib/net";
import { seedAssistant } from "../components/InfoCard";
import { db, uid } from "../lib/db";

export default function Countries() {
  const [path] = useHashRoute();
  const iso = path.split("/")[1]?.toUpperCase();
  return iso ? <CountryProfile iso3={iso} /> : <CountryList />;
}

function CountryList() {
  const list = useAsync(() => listCountries(), []);
  const [q, setQ] = useState("");
  const [region, setRegion] = useState("all");
  const [sort, setSort] = useState("name");
  const regions = useMemo(() => [...new Set((list.data?.countries ?? []).map((c) => c.region))].sort(), [list.data]);
  const rows = useMemo(() => {
    const r = (list.data?.countries ?? []).filter((c) => (region === "all" || c.region === region) && (!q || (c.name.common + c.name.official + (c.capital?.join() ?? "")).toLowerCase().includes(q.toLowerCase())));
    return sort === "pop" ? [...r].sort((a, b) => b.population - a.population) : sort === "area" ? [...r].sort((a, b) => b.area - a.area) : r;
  }, [list.data, q, region, sort]);
  return (
    <div>
      <PageHeader icon={<Flag className="size-5" />} title="Country Profiles" subtitle="Reference profiles for every country and territory: facts, economy, industry, trade, energy and transport indicators, memberships, recent news and hazards — each figure with its source and year." />
      <div className="space-y-4 p-4 lg:p-6">
        <div className="flex flex-wrap gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or capital" className="max-w-xs" aria-label="Search countries" />
          <Select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
            <option value="all">All regions</option>
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="name">Sort: name</option>
            <option value="pop">Sort: population</option>
            <option value="area">Sort: area</option>
          </Select>
          <span className="ml-auto self-center text-xs text-muted">{rows.length} shown</span>
        </div>
        {list.loading && <Loading label="Loading countries from REST Countries…" />}
        {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((c) => (
            <a key={c.cca3} href={`#/countries/${c.cca3}`} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2.5 hover:border-cyan-500/40 hover:bg-raised">
              <img src={c.flags.svg} alt={c.flags.alt ?? `Flag of ${c.name.common}`} className="h-7 w-10 shrink-0 rounded-sm border border-line object-cover" loading="lazy" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-text">{c.name.common}</div>
                <div className="truncate text-[11px] text-dim">{c.capital?.[0] ?? "—"} · {c.subregion ?? c.region}</div>
              </div>
              <div className="text-right font-mono text-[11px] text-muted">{fmtCompact(c.population)}</div>
            </a>
          ))}
        </div>
        <SourceLine sources={["restcountries"]} fetchedAt={list.data?.fetchedAt} extra={<span>Population figures are REST Countries estimates; World Bank series inside each profile give dated values.</span>} />
      </div>
    </div>
  );
}

const ECON: IndicatorKey[] = ["gdp", "gdpPc", "growth", "inflation", "trade", "exports", "imports", "agri", "industry", "manuf", "services", "elecAccess", "renew", "fossilElec", "energyImports", "airPax", "rail", "port", "pop", "urban", "internet"];

function CountryProfile({ iso3 }: { iso3: string }) {
  const c = useAsync(() => getCountry(iso3), [iso3]);
  const wb = useAsync(() => worldBank(iso3, ECON), [iso3]);
  const wd = useAsync(() => wikidataCountry(iso3), [iso3]);
  const name = c.data?.country.name.common;
  const wiki = useAsync(() => wikiSummary(name!), [name], { enabled: !!name });
  const news = useAsync(() => searchNews({ query: `"${name}"`, timespan: "3d", max: 25, language: "english", sort: "hybridrel" }), [name], { enabled: !!name });
  const hazards = useAsync(async () => {
    const shapes = await loadCountryShapes();
    const f = shapes.features.find((x) => x.properties.iso3 === iso3);
    const [q, g, e] = await Promise.allSettled([getQuakes("4.5_week"), getGdacs(), getEonet(30)]);
    const box = f ? bboxOf(f) : null;
    const inBox = (lat: number, lon: number) => !!box && lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3];
    return {
      quakes: q.status === "fulfilled" ? q.value.quakes.filter((x) => inBox(x.lat, x.lon)) : null,
      gdacs: g.status === "fulfilled" ? g.value.items.filter((x) => (x.facts?.find((k) => k[0] === "Countries")?.[1] ?? "").toLowerCase().includes((name ?? "").toLowerCase())) : null,
      eonet: e.status === "fulfilled" ? e.value.items.filter((x) => inBox(x.lat, x.lon)) : null,
      hasShape: !!f,
    };
  }, [iso3, name], { enabled: !!name });
  const transport = useAsync(async () => {
    const [a, p] = await Promise.all([loadAirports(), loadPorts()]);
    const cca2 = c.data?.country.cca2;
    return { large: a.filter((x) => x.country === cca2 && x.type === "large").length, medium: a.filter((x) => x.country === cca2 && x.type === "medium").length, sched: a.filter((x) => x.country === cca2 && x.sched).length, ports: p.filter((x) => x.iso3 === iso3).length };
  }, [c.data?.country.cca2], { enabled: !!c.data });

  if (c.loading && !c.data) return <Loading label="Loading country profile…" className="p-8" />;
  if (c.error) return <div className="p-6"><a href="#/countries" className="text-sm text-cyan-300">← All countries</a><ErrorBox error={c.error} onRetry={c.reload} /></div>;
  const x = c.data!.country;
  const s = wb.data;
  const latest = (k: IndicatorKey) => s?.[k]?.latest;
  const addToGraph = async () => {
    await db.nodes.add({ id: uid(), projectId: localStorage.getItem("atelier-osint:last-project") || undefined, label: x.name.common, type: "country", notes: `${x.name.official}. Capital: ${x.capital?.join(", ")}.`, source: { kind: "url", label: "REST Countries", url: `https://restcountries.com/v3.1/alpha/${iso3}`, accessedAt: Date.now() }, createdAt: Date.now() });
    toast("Country added to the relationship graph");
  };

  return (
    <div>
      <div className="border-b border-line bg-panel/60 px-5 py-4 lg:px-6">
        <a href="#/countries" className="inline-flex items-center gap-1 text-xs text-muted hover:text-cyan-300"><ArrowLeft className="size-3" /> All countries</a>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <img src={x.flags.svg} alt={x.flags.alt ?? `Flag of ${x.name.common}`} className="h-12 w-[72px] rounded border border-line object-cover" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold">{x.name.common}</h1>
            <div className="text-[13px] text-muted">{x.name.official} · {x.subregion ?? x.region}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Bot className="size-4" />} onClick={() => seedAssistant(`Give me a structured briefing on ${x.name.common}: government, economy, infrastructure, international relationships and recent developments. Cite the attached sources.`, undefined, [`country:${iso3}`, `news:"${x.name.common}"`])}>Ask AI</Button>
            <Button icon={<Share2 className="size-4" />} onClick={addToGraph}>Add to graph</Button>
            <a href={`#/news?q=${encodeURIComponent(`"${x.name.common}"`)}`} className="inline-flex h-9 items-center gap-2 rounded-md border border-line-2 bg-raised px-3.5 text-sm hover:bg-line-2"><Newspaper className="size-4" /> News</a>
            <a href={`#/map?lat=${x.latlng[0]}&lon=${x.latlng[1]}&z=5`} className="inline-flex h-9 items-center gap-2 rounded-md border border-line-2 bg-raised px-3.5 text-sm hover:bg-line-2"><Globe2 className="size-4" /> Map</a>
          </div>
        </div>
      </div>
      <div className="grid gap-4 p-4 lg:p-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Key facts" />
          <div className="px-4 py-3">
            <KV
              rows={[
                ["Capital", x.capital?.join(", ") ?? "—"],
                ["Population (est.)", `${fmtNum(x.population)}${latest("pop") ? ` · WB ${latest("pop")!.year}: ${fmtNum(latest("pop")!.value)}` : ""}`],
                ["Area", `${fmtNum(x.area)} km²`],
                ["Density", x.area ? `${fmtNum(x.population / x.area, 1)} / km²` : "—"],
                ["Languages", Object.values(x.languages ?? {}).join(", ") || "—"],
                ["Currencies", Object.values(x.currencies ?? {}).map((v) => `${v.name}${v.symbol ? ` (${v.symbol})` : ""}`).join(", ") || "—"],
                ["Time zones", x.timezones.slice(0, 4).join(", ") + (x.timezones.length > 4 ? ` +${x.timezones.length - 4}` : "")],
                ["Continent", x.continents.join(", ")],
                ["Landlocked", x.landlocked ? "Yes" : "No"],
                ["UN member", x.unMember ? "Yes" : "No"],
                ["Calling code", x.idd?.root ? `${x.idd.root}${x.idd.suffixes?.length === 1 ? x.idd.suffixes[0] : ""}` : "—"],
                ["Internet TLD", x.tld?.join(", ") ?? "—"],
                ["Drives on", x.car?.side ?? "—"],
              ]}
            />
          </div>
          <SourceLine sources={["restcountries", "worldbank"]} fetchedAt={c.data!.fetchedAt} />
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Overview & government" />
          <div className="space-y-3 px-4 py-3 text-[13px]">
            {wiki.loading && <Loading className="py-2" />}
            {wiki.data && (
              <p className="leading-relaxed text-text/90">
                {wiki.data.extract} <ExtLink href={wiki.data.url} className="text-xs">Wikipedia</ExtLink>
              </p>
            )}
            {wiki.error && <div className="text-xs text-rose-300">Wikipedia summary unavailable: {wiki.error}</div>}
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Basic form of government (Wikidata P122)</div>
              {wd.loading ? <Loading className="py-1" /> : wd.error ? <div className="text-xs text-rose-300">{wd.error}</div> : <div className="mt-1 flex flex-wrap gap-1.5">{wd.data?.government.length ? wd.data.government.map((g) => <Badge key={g} tone="info">{g}</Badge>) : <span className="text-muted">Not recorded</span>}</div>}
            </div>
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Land borders</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {x.borders?.length ? x.borders.map((b) => <a key={b} href={`#/countries/${b}`} className="rounded border border-line-2 px-1.5 py-0.5 font-mono text-[11px] hover:border-cyan-500/50 hover:text-cyan-200">{b}</a>) : <span className="text-muted">None (island or exclave)</span>}
              </div>
            </div>
          </div>
          <SourceLine sources={["wikipedia", "wikidata", "restcountries"]} fetchedAt={wd.data?.fetchedAt} />
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Economy" subtitle="GDP (current US$) and annual growth, World Bank" />
          {wb.loading && <Loading />}
          {wb.error && <ErrorBox error={wb.error} onRetry={wb.reload} />}
          {s && (
            <>
              <div className="grid grid-cols-2 gap-3 px-4 pt-3 md:grid-cols-4">
                <Metric label="GDP" s={s.gdp} fmt={(v) => `$${fmtCompact(v)}`} />
                <Metric label="GDP per capita" s={s.gdpPc} fmt={(v) => `$${fmtNum(v)}`} />
                <Metric label="GDP growth" s={s.growth} fmt={(v) => `${v.toFixed(1)}%`} />
                <Metric label="Inflation" s={s.inflation} fmt={(v) => `${v.toFixed(1)}%`} />
              </div>
              <ChartBox height={220}>
                <LineChart data={mergeSeries({ "GDP growth %": s.growth, "Inflation %": s.inflation })}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="year" {...AXIS} />
                  <YAxis {...AXIS} width={34} />
                  <Tooltip {...TOOLTIP} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line dataKey="GDP growth %" stroke="#22d3ee" dot={false} strokeWidth={1.6} connectNulls />
                  <Line dataKey="Inflation %" stroke="#f472b6" dot={false} strokeWidth={1.6} connectNulls />
                </LineChart>
              </ChartBox>
            </>
          )}
          <SourceLine sources={["worldbank"]} url={`https://data.worldbank.org/country/${iso3}`} />
        </Card>
        <Card>
          <CardHeader title="Major industries" subtitle="Value added, % of GDP (latest year)" />
          {s && <BarList rows={([["Services", s.services], ["Industry (incl. construction)", s.industry], ["Manufacturing (part of industry)", s.manuf], ["Agriculture, forestry, fishing", s.agri]] as [string, Series | undefined][]).filter(([, v]) => v?.latest).map(([label, v]) => ({ label: `${label} (${v!.latest!.year})`, value: v!.latest!.value }))} format={(n) => `${n.toFixed(1)}%`} color="#a78bfa" />}
          <SourceLine sources={["worldbank"]} />
        </Card>

        <Card>
          <CardHeader title="International trade" subtitle="Goods and services, current US$" />
          {s && (
            <>
              <div className="grid grid-cols-3 gap-2 px-4 pt-3">
                <Metric label="Exports" s={s.exports} fmt={(v) => `$${fmtCompact(v)}`} />
                <Metric label="Imports" s={s.imports} fmt={(v) => `$${fmtCompact(v)}`} />
                <Metric label="Trade/GDP" s={s.trade} fmt={(v) => `${v.toFixed(0)}%`} />
              </div>
              <ChartBox height={180}>
                <LineChart data={mergeSeries({ Exports: s.exports, Imports: s.imports })}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="year" {...AXIS} />
                  <YAxis {...AXIS} width={46} tickFormatter={(v) => fmtCompact(v)} />
                  <Tooltip {...TOOLTIP} formatter={(v) => `$${fmtCompact(Number(v))}`} />
                  <Line dataKey="Exports" stroke="#34d399" dot={false} connectNulls />
                  <Line dataKey="Imports" stroke="#fb923c" dot={false} connectNulls />
                </LineChart>
              </ChartBox>
            </>
          )}
          <SourceLine sources={["worldbank"]} />
        </Card>
        <Card>
          <CardHeader title="Energy infrastructure" />
          {s && (
            <div className="grid grid-cols-2 gap-2 px-4 py-3">
              <Metric label={WB_INDICATORS.elecAccess.label} s={s.elecAccess} fmt={(v) => `${v.toFixed(1)}%`} />
              <Metric label={WB_INDICATORS.renew.label} s={s.renew} fmt={(v) => `${v.toFixed(1)}%`} />
              <Metric label={WB_INDICATORS.fossilElec.label} s={s.fossilElec} fmt={(v) => `${v.toFixed(1)}%`} />
              <Metric label={WB_INDICATORS.energyImports.label} s={s.energyImports} fmt={(v) => `${v.toFixed(0)}%`} />
            </div>
          )}
          <SourceLine sources={["worldbank"]} extra={<a href={`#/infrastructure`} className="text-cyan-300 hover:underline">Map power plants →</a>} />
        </Card>
        <Card>
          <CardHeader title="Transportation infrastructure" />
          <div className="grid grid-cols-2 gap-2 px-4 py-3">
            {s && <Metric label={WB_INDICATORS.airPax.label} s={s.airPax} fmt={fmtCompact} />}
            {s && <Metric label={WB_INDICATORS.rail.label} s={s.rail} fmt={(v) => `${fmtNum(v)} km`} />}
            {s && <Metric label={WB_INDICATORS.port.label} s={s.port} fmt={fmtCompact} />}
            <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
              <div className="text-[11px] leading-tight text-muted">Airports in dataset</div>
              <div className="mt-1 font-mono text-lg text-cyan-300">{transport.data ? `${transport.data.large} L / ${transport.data.medium} M` : "…"}</div>
              <div className="text-[10px] text-dim">{transport.data ? `${transport.data.sched} with scheduled service · ${transport.data.ports} ports` : "OurAirports + Natural Earth"}</div>
            </div>
          </div>
          <SourceLine sources={["worldbank", "bundled"]} />
        </Card>

        <Card>
          <CardHeader title="International memberships" subtitle="Current memberships recorded in Wikidata (P463)" />
          {wd.loading && <Loading />}
          {wd.data && (wd.data.memberships.length ? (
            <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto px-4 py-3">
              {wd.data.memberships.map((m) => <Badge key={m} tone="muted">{m}</Badge>)}
            </div>
          ) : <Empty title="No memberships recorded" />)}
          <SourceLine sources={["wikidata"]} url={wd.data?.item} extra={<span>Community-edited; verify against the organisation's member list.</span>} />
        </Card>
        <Card>
          <CardHeader title="Recent news" subtitle={`GDELT, last 3 days, English`} actions={<a href={`#/news?q=${encodeURIComponent(`"${x.name.common}"`)}`} className="text-xs text-cyan-300 hover:underline">More →</a>} />
          {news.loading && <Loading />}
          {news.error && <ErrorBox error={news.error} onRetry={news.reload} />}
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {(news.data?.articles ?? []).slice(0, 12).map((a) => (
              <li key={a.url} className="px-4 py-2">
                <a href={a.url} target="_blank" rel="noreferrer" className="text-[13px] leading-snug text-text hover:text-cyan-200">{a.title}</a>
                <div className="text-[11px] text-dim">{a.domain} · {ago(gdeltDate(a.seendate))}</div>
              </li>
            ))}
          </ul>
          <SourceLine sources={["gdelt"]} fetchedAt={news.data?.fetchedAt} />
        </Card>
        <Card>
          <CardHeader title="Natural hazards" subtitle="Current events inside the country's bounding box or naming it" />
          {hazards.loading && <Loading />}
          {hazards.data && (
            <div className="space-y-3 px-4 py-3 text-[13px]">
              <HazardList title="Earthquakes M4.5+ (7 days)" items={hazards.data.quakes?.map((q) => ({ t: q.time, label: `M${q.mag.toFixed(1)} — ${q.place}`, url: q.url }))} />
              <HazardList title="GDACS alerts" items={hazards.data.gdacs?.map((g) => ({ t: String(g.eventTime), label: `${g.facts?.[0]?.[1]} · ${g.name}`, url: g.sourceUrl }))} />
              <HazardList title="NASA EONET events (30 days)" items={hazards.data.eonet?.map((e) => ({ t: String(e.updated), label: `${e.category}: ${e.name}`, url: e.sourceUrl }))} />
              {!hazards.data.hasShape && <div className="text-[11px] text-amber-300">No boundary in the 1:110m dataset (small territory); bounding-box matches unavailable.</div>}
              <div className="text-[11px] text-dim">Bounding boxes include some neighbouring areas; check each event's location.</div>
            </div>
          )}
          <SourceLine sources={["usgs", "gdacs", "eonet"]} />
        </Card>
      </div>
    </div>
  );
}

function Metric({ label, s, fmt }: { label: string; s?: Series; fmt: (v: number) => string }) {
  return (
    <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
      <div className="text-[11px] leading-tight text-muted">{label}</div>
      <div className="mt-1 font-mono text-lg text-cyan-300">{s?.latest ? fmt(s.latest.value) : "—"}</div>
      <div className="text-[10px] text-dim">{s?.latest ? s.latest.year : "No data reported"}</div>
    </div>
  );
}
function mergeSeries(map: Record<string, Series | undefined>) {
  const years = new Map<number, Record<string, number>>();
  for (const [k, s] of Object.entries(map)) for (const p of s?.points ?? []) years.set(p.year, { ...(years.get(p.year) ?? { year: p.year }), [k]: p.value });
  return [...years.values()].sort((a, b) => a.year - b.year);
}
function HazardList({ title, items }: { title: string; items: { t: number | string; label: string; url?: string }[] | null | undefined }) {
  return (
    <div>
      <div className="text-[11px] font-medium uppercase tracking-wide text-dim">{title}</div>
      {items === null ? <div className="text-xs text-rose-300">Source unavailable</div> : !items?.length ? <div className="text-xs text-muted">None current</div> : (
        <ul className="mt-1 space-y-1">
          {items.slice(0, 6).map((i, k) => (
            <li key={k} className="text-[12px]">{i.url ? <ExtLink href={i.url}>{i.label}</ExtLink> : i.label} <span className="text-dim">· {fmtTime(i.t)}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}
