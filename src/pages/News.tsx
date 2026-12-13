import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { Archive, Bot, ExternalLink, Map as MapIcon, Newspaper, Search } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, Input, Loading, Notice, PageHeader, Select, SourceLine, cx, toast } from "../components/ui";
import { AXIS, BarList, ChartBox, GRID, TOOLTIP } from "../components/charts";
import { IntelMap } from "../components/IntelMap";
import { openSaveEvidence } from "../components/SaveEvidence";
import { useAsync } from "../lib/hooks";
import { NEWS_CATEGORIES, searchNews, newsTimeline, newsGeo, gdeltDate, type NewsQuery } from "../lib/sources/news";
import { ago, fmtTime } from "../lib/net";
import { seedAssistant } from "../components/InfoCard";
import { db, uid } from "../lib/db";
import type { IntelItem } from "../lib/types";

const COUNTRIES = [["", "Any publisher country"], ["US", "United States"], ["UK", "United Kingdom"], ["IN", "India"], ["AS", "Australia"], ["CA", "Canada"], ["FR", "France"], ["GM", "Germany"], ["JA", "Japan"], ["CH", "China"], ["RS", "Russia"], ["BR", "Brazil"], ["SF", "South Africa"], ["NI", "Nigeria"], ["KE", "Kenya"], ["UP", "Ukraine"], ["IS", "Israel"], ["TU", "Turkey"], ["MX", "Mexico"], ["ID", "Indonesia"], ["PK", "Pakistan"]];
const LANGS = [["english", "English"], ["", "Any language"], ["spanish", "Spanish"], ["french", "French"], ["german", "German"], ["arabic", "Arabic"], ["russian", "Russian"], ["chinese", "Chinese"], ["portuguese", "Portuguese"], ["hindi", "Hindi"]];

export default function News({ params }: { params: URLSearchParams }) {
  const initialCat = NEWS_CATEGORIES.find((c) => c.id === params.get("cat")) ?? NEWS_CATEGORIES[0];
  const [cat, setCat] = useState<string>(params.get("q") ? "custom" : initialCat.id);
  const [custom, setCustom] = useState(params.get("q") ?? "");
  const [timespan, setTimespan] = useState("24h");
  const [language, setLanguage] = useState("english");
  const [country, setCountry] = useState("");
  const [domain, setDomain] = useState("");
  const [sort, setSort] = useState<NewsQuery["sort"]>("datedesc");
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [showGeo, setShowGeo] = useState(false);
  const [geoSel, setGeoSel] = useState<IntelItem | null>(null);
  const [submitted, setSubmitted] = useState(0);

  const baseQuery = cat === "custom" ? custom.trim() : NEWS_CATEGORIES.find((c) => c.id === cat)!.query;
  const q: NewsQuery = { query: baseQuery, timespan, language: language || undefined, sourcecountry: country || undefined, domain: domain.trim() || undefined, sort, max: 150 };
  const key = JSON.stringify(q);
  const enabled = baseQuery.length >= 3;
  const res = useAsync(() => searchNews(q), [key, submitted], { enabled });
  const tl = useAsync(() => newsTimeline({ ...q, timespan: timespan === "1h" || timespan === "6h" ? "24h" : timespan }), [key, submitted], { enabled });
  const geo = useAsync(() => newsGeo(baseQuery, timespan === "1h" ? "6h" : timespan), [baseQuery, timespan, submitted], { enabled: enabled && showGeo });

  const articles = useMemo(() => (res.data?.articles ?? []).filter((a) => !filter || (a.title + a.domain).toLowerCase().includes(filter.toLowerCase())), [res.data, filter]);
  const byDomain = useMemo(() => tally(res.data?.articles.map((a) => a.domain) ?? []).slice(0, 10), [res.data]);
  const byCountry = useMemo(() => tally(res.data?.articles.map((a) => a.sourcecountry || "Unknown") ?? []).slice(0, 10), [res.data]);
  const byLang = useMemo(() => tally(res.data?.articles.map((a) => a.language || "Unknown") ?? []).slice(0, 6), [res.data]);

  const togglePick = (url: string) => setPicked((p) => (p.includes(url) ? p.filter((x) => x !== url) : p.length >= 4 ? (toast("Pick up to 4 articles", "info"), p) : [...p, url]));
  const pickedArticles = (res.data?.articles ?? []).filter((a) => picked.includes(a.url));

  return (
    <div>
      <PageHeader
        icon={<Newspaper className="size-5" />}
        title="World News"
        subtitle="Worldwide online news indexed by GDELT every 15 minutes. These are media reports, not verified facts: compare sources, check originals, and record what you rely on in a workspace."
      />
      <div className="space-y-4 p-4 lg:p-6">
        <Card>
          <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3">
            {NEWS_CATEGORIES.map((c) => (
              <button key={c.id} onClick={() => setCat(c.id)} className={cx("rounded-md border px-2.5 py-1 text-xs", cat === c.id ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200" : "border-line-2 text-muted hover:text-text")}>
                {c.label}
              </button>
            ))}
            <button onClick={() => setCat("custom")} className={cx("rounded-md border px-2.5 py-1 text-xs", cat === "custom" ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200" : "border-line-2 text-muted hover:text-text")}>
              Custom search
            </button>
          </div>
          <form
            className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (cat !== "custom") setCat("custom");
              setSubmitted((n) => n + 1);
            }}
          >
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-dim" />
              <Input value={cat === "custom" ? custom : baseQuery} onChange={(e) => { setCat("custom"); setCustom(e.target.value); }} placeholder='Keywords, "exact phrase", OR groups — e.g. (port strike OR dockworkers) Rotterdam' className="pl-8" aria-label="Search query" />
            </div>
            <Select value={timespan} onChange={(e) => setTimespan(e.target.value)} aria-label="Time span">
              <option value="1h">Last hour</option>
              <option value="6h">Last 6 hours</option>
              <option value="24h">Last 24 hours</option>
              <option value="3d">Last 3 days</option>
              <option value="1w">Last week</option>
            </Select>
            <Select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
              {LANGS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
            <Select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Publisher country">
              {COUNTRIES.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as NewsQuery["sort"])} aria-label="Sort">
              <option value="datedesc">Newest first</option>
              <option value="hybridrel">Most relevant</option>
            </Select>
            <Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="Domain (e.g. reuters.com)" className="md:w-44" aria-label="Domain filter" />
          </form>
          {res.data && <div className="border-t border-line px-4 py-2 font-mono text-[11px] text-dim">GDELT query: {res.data.query}</div>}
        </Card>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="flex min-h-[400px] flex-col">
            <CardHeader
              title={`Articles${res.data ? ` (${articles.length}${filter ? ` of ${res.data.articles.length}` : ""})` : ""}`}
              subtitle="Syndicated duplicates removed by title. Tick articles to compare or summarize them with AI."
              actions={
                <>
                  <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter results…" className="h-8 w-40 text-xs" aria-label="Filter results" />
                  <Button size="sm" variant={showGeo ? "primary" : "subtle"} icon={<MapIcon className="size-3.5" />} onClick={() => setShowGeo((v) => !v)}>
                    Map
                  </Button>
                </>
              }
            />
            {picked.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-b border-line bg-cyan-500/5 px-4 py-2 text-xs">
                <span className="text-cyan-200">{picked.length} selected</span>
                <Button size="sm" icon={<Bot className="size-3.5" />} onClick={() => seedAssistant(picked.length > 1 ? "Compare these news reports: where do they agree, where do they differ, and which claims are unverified?" : "Summarize this news report and flag any unverified claims.", undefined, [`paste:${pickedArticles.map((a) => `${a.title}\n${a.url}`).join("\n")}`])}>
                  {picked.length > 1 ? "Compare with AI" : "Summarize with AI"}
                </Button>
                <Button size="sm" icon={<Archive className="size-3.5" />} onClick={async () => {
                  const projectId = localStorage.getItem("atelier-osint:last-project") || undefined;
                  await db.evidence.bulkAdd(pickedArticles.map((a) => ({ id: uid(), projectId, title: a.title, kind: "article" as const, source: a.domain, url: a.url, collectedAt: Date.now(), eventDate: new Date(gdeltDate(a.seendate)).toISOString().slice(0, 10), description: `News article indexed by GDELT (publisher country ${a.sourcecountry}, ${a.language}). Media report; not independently verified.`, verification: "unverified" as const, tags: ["news"] })));
                  toast(`${pickedArticles.length} article(s) saved to the evidence library`);
                  setPicked([]);
                }}>
                  Save selected to evidence
                </Button>
                <button onClick={() => setPicked([])} className="ml-auto text-muted hover:text-text">Clear</button>
              </div>
            )}
            {showGeo && (
              <div className="h-[340px] border-b border-line">
                {geo.error ? <ErrorBox error={geo.error} onRetry={geo.reload} title="GDELT GEO unavailable" /> : <IntelMap layers={[{ id: "geo", label: "Places mentioned", color: "#c084fc", visible: true, items: geo.data?.items ?? [], loading: geo.loading, radius: (i) => 3 + (i.severity ?? 0) * 10 }]} selected={geoSel} onSelect={setGeoSel} showSearch={false} initial={{ lat: 20, lon: 10, zoom: 2 }} />}
              </div>
            )}
            {!enabled && <Empty icon={<Search className="size-8" />} title="Enter a search">At least 3 characters. Use quotes for exact phrases and OR for alternatives.</Empty>}
            {res.loading && !res.data && <Loading label="Querying GDELT (rate-limited to one request per 5 s)…" />}
            {res.error && <ErrorBox error={res.error} onRetry={res.reload} />}
            {res.data && articles.length === 0 && <Empty title="No articles found">Try a longer time span, a different language, or fewer filters.</Empty>}
            <ul className="flex-1 divide-y divide-line">
              {articles.map((a) => (
                <li key={a.url} className="group flex gap-3 px-4 py-3">
                  <input type="checkbox" className="mt-1 size-4 shrink-0 accent-cyan-500" checked={picked.includes(a.url)} onChange={() => togglePick(a.url)} aria-label="Select article" />
                  {a.socialimage && <img src={a.socialimage} alt="" loading="lazy" className="hidden h-16 w-24 shrink-0 rounded object-cover sm:block" onError={(e) => (e.currentTarget.style.display = "none")} />}
                  <div className="min-w-0 flex-1">
                    <a href={a.url} target="_blank" rel="noreferrer" className="text-[14px] leading-snug text-text hover:text-cyan-200">
                      {a.title}
                    </a>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-dim">
                      <span className="text-muted">{a.domain}</span>
                      <span>· {a.sourcecountry || "—"}</span>
                      <span>· {a.language}</span>
                      <span title={fmtTime(gdeltDate(a.seendate))}>· seen {ago(gdeltDate(a.seendate))}</span>
                      <Badge tone="warn" title="Media report indexed automatically by GDELT">News report</Badge>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1 opacity-60 group-hover:opacity-100">
                    <button title="Save to evidence" className="rounded p-1 hover:bg-raised hover:text-cyan-300" onClick={() => openSaveEvidence({ title: a.title, kind: "article", source: a.domain, url: a.url, eventDate: new Date(gdeltDate(a.seendate)).toISOString().slice(0, 10), description: `News article indexed by GDELT (publisher country ${a.sourcecountry}, ${a.language}). Media report; not independently verified.` })}>
                      <Archive className="size-4" />
                    </button>
                    <a title="Open original" href={a.url} target="_blank" rel="noreferrer" className="rounded p-1 hover:bg-raised hover:text-cyan-300">
                      <ExternalLink className="size-4" />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
            <SourceLine sources={["gdelt"]} fetchedAt={res.data?.fetchedAt} url={res.data?.url} />
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Coverage volume" subtitle="Matching articles per interval (raw counts)" />
              {tl.error ? (
                <ErrorBox error={tl.error} onRetry={tl.reload} />
              ) : tl.loading && !tl.data ? (
                <Loading />
              ) : (
                <ChartBox height={180}>
                  <AreaChart data={(tl.data?.points ?? []).map((p) => ({ ...p, label: new Date(p.t).toISOString().slice(5, 16).replace("T", " ") }))}>
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="label" {...AXIS} minTickGap={50} />
                    <YAxis {...AXIS} width={34} />
                    <Tooltip {...TOOLTIP} />
                    <Area dataKey="value" name="Articles" stroke="#22d3ee" fill="#22d3ee22" strokeWidth={1.5} />
                  </AreaChart>
                </ChartBox>
              )}
              <SourceLine sources={["gdelt"]} fetchedAt={tl.data?.fetchedAt} />
            </Card>
            <Card>
              <CardHeader title="Top publishers" subtitle="In this result set" />
              <BarList rows={byDomain} onClick={(d) => setDomain(d)} />
            </Card>
            <Card>
              <CardHeader title="Publisher countries" subtitle="Where outlets are based — not where events happened" />
              <BarList rows={byCountry} color="#34d399" />
            </Card>
            <Card>
              <CardHeader title="Languages" />
              <BarList rows={byLang} color="#a78bfa" />
            </Card>
            <Notice>GDELT translates and indexes articles automatically. Titles in other languages are shown as published. Always read the original before relying on a report.</Notice>
          </div>
        </div>
      </div>
    </div>
  );
}

function tally(values: string[]) {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
