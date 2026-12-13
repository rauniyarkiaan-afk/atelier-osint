import { useMemo, useState } from "react";
import type L from "leaflet";
import { Download, Factory, RefreshCw } from "lucide-react";
import { Badge, Button, Card, CardHeader, Checkbox, Empty, ErrorBox, ExtLink, Input, Loading, Notice, PageHeader, Select, SourceLine, cx } from "../components/ui";
import { BarList } from "../components/charts";
import { IntelMap, type MapLayer, type MapView } from "../components/IntelMap";
import { useAsync } from "../lib/hooks";
import { overpassInfra, INFRA_CATEGORIES } from "../lib/sources/geo";
import { listCountries, worldBank, WB_INDICATORS, type IndicatorKey } from "../lib/sources/countries";
import { STATIC_OVERLAYS } from "../lib/basemaps";
import { download, toCSV, stamp } from "../lib/export";
import { fmtCompact, fmtNum } from "../lib/net";
import type { IntelItem } from "../lib/types";

const PRESETS = [
  { label: "Rotterdam port area", lat: 51.93, lon: 4.2, zoom: 10 },
  { label: "Panama Canal", lat: 9.1, lon: -79.75, zoom: 10 },
  { label: "Singapore", lat: 1.3, lon: 103.8, zoom: 10 },
  { label: "Lower Rhine–Ruhr", lat: 51.45, lon: 6.9, zoom: 9 },
  { label: "Houston Ship Channel", lat: 29.7, lon: -95.1, zoom: 10 },
  { label: "Three Gorges Dam", lat: 30.82, lon: 111.0, zoom: 10 },
  { label: "Mumbai", lat: 19.05, lon: 72.9, zoom: 10 },
];

export default function Infrastructure() {
  const [view, setView] = useState<MapView | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [cats, setCats] = useState<string[]>(["power", "airport", "port", "dam", "rail"]);
  const [req, setReq] = useState(0);
  const [rail, setRail] = useState(true);
  const [selected, setSelected] = useState<IntelItem | null>(null);
  const [filterCat, setFilterCat] = useState("all");
  const [q, setQ] = useState("");
  const usable = cats.filter((c) => (view?.zoom ?? 0) >= INFRA_CATEGORIES[c].minZoom);
  const infra = useAsync(() => overpassInfra(usable, view!.bbox, 800), [req], { enabled: req > 0 && !!view && usable.length > 0 });

  const layers: MapLayer[] = useMemo(
    () => [{ id: "infra", label: "OSM infrastructure", color: "#fbbf24", visible: true, items: infra.data?.items ?? [], loading: infra.loading, error: infra.error, radius: () => 4.5, colorFor: (i) => Object.values(INFRA_CATEGORIES).find((c) => c.label === i.category)?.color ?? "#fbbf24" }],
    [infra.data, infra.loading, infra.error],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of infra.data?.items ?? []) m.set(i.category ?? "Other", (m.get(i.category ?? "Other") ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [infra.data]);
  const energy = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of infra.data?.items ?? []) {
      const src = i.facts?.find((f) => f[0] === "Energy source")?.[1];
      if (src) for (const s of src.split(";")) m.set(s.trim(), (m.get(s.trim()) ?? 0) + 1);
    }
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [infra.data]);
  const rows = (infra.data?.items ?? []).filter((i) => (filterCat === "all" || i.category === filterCat) && (!q || i.name.toLowerCase().includes(q.toLowerCase())));

  return (
    <div>
      <PageHeader icon={<Factory className="size-5" />} title="Infrastructure" subtitle="Airports, ports, power plants, substations, rail, bridges, dams and telecom facilities as mapped in OpenStreetMap, queried live for the area you are viewing. Coverage reflects volunteer mapping and varies by region." />
      <div className="space-y-4 p-4 lg:p-6">
        <Card>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            {Object.entries(INFRA_CATEGORIES).map(([k, c]) => (
              <Checkbox key={k} checked={cats.includes(k)} onChange={(v) => setCats((s) => (v ? [...s, k] : s.filter((x) => x !== k)))} label={<span><span className="mr-1 inline-block size-2 rounded-full" style={{ background: c.color }} />{c.label} <span className="text-dim">z{c.minZoom}+</span></span>} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
            <Button variant="primary" icon={<RefreshCw className="size-4" />} onClick={() => setReq((n) => n + 1)} loading={infra.loading} disabled={!usable.length}>
              Query current view
            </Button>
            <Select defaultValue="" onChange={(e) => { const p = PRESETS[+e.target.value]; if (p) map?.flyTo([p.lat, p.lon], p.zoom); }} aria-label="Example areas">
              <option value="" disabled>Example areas…</option>
              {PRESETS.map((p, i) => (
                <option key={p.label} value={i}>{p.label}</option>
              ))}
            </Select>
            <Checkbox checked={rail} onChange={setRail} label="Railway network overlay" />
            <span className="ml-auto text-xs text-muted">Zoom {view?.zoom ?? "—"} · {usable.length} of {cats.length} selected categories available at this zoom</span>
          </div>
        </Card>
        {!usable.length && cats.length > 0 && <Notice tone="warn">Zoom in further. Each category has a minimum zoom so queries stay small enough for the free Overpass servers.</Notice>}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="overflow-hidden">
            <div className="h-[560px]">
              <IntelMap layers={layers} selected={selected} onSelect={setSelected} onView={setView} onReady={setMap} initial={{ lat: 51.9, lon: 4.3, zoom: 9 }} tileOverlays={rail ? [STATIC_OVERLAYS.rail] : []} />
            </div>
            <SourceLine sources={["overpass"]} fetchedAt={infra.data?.fetchedAt} extra={infra.data?.osmBase ? <span>OSM data as of {infra.data.osmBase}</span> : undefined} />
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader title="Features by category" subtitle="In the last query" />
              {counts.length ? <BarList rows={counts} color="#fbbf24" onClick={setFilterCat} /> : <Empty title={infra.loading ? "Querying…" : "Run a query to see counts"} />}
            </Card>
            <Card>
              <CardHeader title="Power plants by energy source" subtitle="OSM plant:source tag" />
              {energy.length ? <BarList rows={energy} color="#34d399" /> : <Empty title="No tagged power plants in results" />}
            </Card>
          </div>
        </div>
        <Card>
          <CardHeader
            title={`Results (${rows.length})`}
            actions={
              <>
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name" className="h-8 w-40 text-xs" aria-label="Filter by name" />
                <Select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} className="h-8 text-xs" aria-label="Category">
                  <option value="all">All categories</option>
                  {counts.map((c) => (
                    <option key={c.label}>{c.label}</option>
                  ))}
                </Select>
                <Button size="sm" icon={<Download className="size-3.5" />} disabled={!rows.length} onClick={() => download(`infrastructure-${stamp()}.csv`, toCSV(rows.map((r) => ({ name: r.name, category: r.category, lat: r.lat, lon: r.lon, ...Object.fromEntries(r.facts ?? []), osm_url: r.sourceUrl, source: "OpenStreetMap contributors (ODbL)" }))), "text/csv")}>
                  CSV
                </Button>
              </>
            }
          />
          {infra.error && <ErrorBox error={infra.error} onRetry={infra.reload} />}
          {infra.loading && !infra.data && <Loading label="Querying OpenStreetMap…" />}
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-panel text-[11px] uppercase tracking-wide text-dim">
                <tr><th className="px-4 py-2 text-left font-medium">Name</th><th className="px-2 text-left font-medium">Category</th><th className="px-2 text-left font-medium">Details</th><th className="px-4 text-right font-medium">OSM</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 500).map((r) => (
                  <tr key={r.id} className={cx("cursor-pointer hover:bg-raised", selected?.id === r.id && "bg-cyan-500/8")} onClick={() => { setSelected(r); map?.flyTo([r.lat, r.lon], Math.max(map.getZoom(), 12)); }}>
                    <td className="px-4 py-1.5 text-text">{r.name}</td>
                    <td className="px-2"><Badge tone="muted">{r.category}</Badge></td>
                    <td className="px-2 text-[12px] text-muted">{(r.facts ?? []).map(([k, v]) => `${k}: ${v}`).join(" · ")}</td>
                    <td className="px-4 text-right">{r.sourceUrl && <ExtLink href={r.sourceUrl}>view</ExtLink>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <CountryInfra />
      </div>
    </div>
  );
}

const INFRA_KEYS: IndicatorKey[] = ["elecAccess", "renew", "fossilElec", "energyImports", "rail", "port", "airPax", "airDep", "internet", "urban"];
function CountryInfra() {
  const list = useAsync(() => listCountries(), []);
  const [iso, setIso] = useState("USA");
  const wb = useAsync(() => worldBank(iso, INFRA_KEYS), [iso]);
  return (
    <Card>
      <CardHeader
        title="National infrastructure indicators"
        subtitle="World Bank Open Data — latest available year shown for each indicator"
        actions={
          <Select value={iso} onChange={(e) => setIso(e.target.value)} className="h-8 max-w-56 text-xs" aria-label="Country">
            {(list.data?.countries ?? [{ cca3: "USA", name: { common: "United States" } }]).map((c) => (
              <option key={c.cca3} value={c.cca3}>{c.name.common}</option>
            ))}
          </Select>
        }
      />
      {wb.loading && <Loading />}
      {wb.error && <ErrorBox error={wb.error} onRetry={wb.reload} />}
      {wb.data && (
        <div className="grid grid-cols-2 gap-3 px-4 py-3 md:grid-cols-3 xl:grid-cols-5">
          {INFRA_KEYS.map((k) => {
            const s = wb.data![k];
            const meta = WB_INDICATORS[k];
            return (
              <div key={k} className="rounded-md border border-line bg-panel-2 px-3 py-2">
                <div className="text-[11px] leading-tight text-muted">{meta.label}</div>
                <div className="mt-1 font-mono text-lg text-cyan-300">{s?.latest ? (meta.unit === "%" ? `${s.latest.value.toFixed(1)}%` : meta.unit === "km" ? `${fmtNum(s.latest.value)} km` : fmtCompact(s.latest.value)) : "—"}</div>
                <div className="text-[10px] text-dim">{s?.latest ? `${s.latest.year}` : "No data reported"}</div>
              </div>
            );
          })}
        </div>
      )}
      <SourceLine sources={["worldbank"]} extra={<a href={`#/countries/${iso}`} className="text-cyan-300 hover:underline">Full country profile →</a>} />
    </Card>
  );
}
