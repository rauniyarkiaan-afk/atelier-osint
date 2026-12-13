import { useMemo, useState } from "react";
import type L from "leaflet";
import { GeoJSON } from "react-leaflet";
import { Anchor, Newspaper, RefreshCw, Ship, ShieldCheck } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, ExtLink, Input, KV, Loading, Notice, PageHeader, SourceLine, Tabs, cx } from "../components/ui";
import { BarList } from "../components/charts";
import { IntelMap, type MapLayer, type MapView } from "../components/IntelMap";
import { useAsync } from "../lib/hooks";
import { loadPorts, portToItem, loadShippingLanes, getAisSnapshot, vesselToItem, shipTypeLabel, type Port } from "../lib/sources/geo";
import { getPointForecast, WMO } from "../lib/sources/weather";
import { STATIC_OVERLAYS } from "../lib/basemaps";
import { fmtNum, fmtTime, getServerStatus } from "../lib/net";
import type { IntelItem } from "../lib/types";

/** Geographic reference points for major maritime chokepoints (coordinates of the passage centre line). */
const CHOKEPOINTS = [
  { name: "Strait of Hormuz", lat: 26.57, lon: 56.25, wiki: "Strait_of_Hormuz", q: '"Strait of Hormuz"' },
  { name: "Strait of Malacca", lat: 2.5, lon: 101.4, wiki: "Strait_of_Malacca", q: '"Strait of Malacca"' },
  { name: "Suez Canal", lat: 30.6, lon: 32.33, wiki: "Suez_Canal", q: '"Suez Canal"' },
  { name: "Bab-el-Mandeb", lat: 12.58, lon: 43.33, wiki: "Bab-el-Mandeb", q: '"Bab el-Mandeb" OR "Bab al-Mandab" OR "Red Sea shipping"' },
  { name: "Panama Canal", lat: 9.08, lon: -79.68, wiki: "Panama_Canal", q: '"Panama Canal"' },
  { name: "Bosphorus", lat: 41.12, lon: 29.07, wiki: "Bosporus", q: "Bosphorus OR Bosporus" },
  { name: "Strait of Gibraltar", lat: 35.96, lon: -5.6, wiki: "Strait_of_Gibraltar", q: '"Strait of Gibraltar"' },
  { name: "Dover Strait", lat: 51.0, lon: 1.45, wiki: "Strait_of_Dover", q: '"Dover Strait" OR "English Channel shipping"' },
  { name: "Danish Straits", lat: 55.6, lon: 10.9, wiki: "Danish_straits", q: '"Danish straits" OR "Great Belt"' },
  { name: "Cape of Good Hope", lat: -34.36, lon: 18.47, wiki: "Cape_of_Good_Hope", q: '"Cape of Good Hope" shipping' },
  { name: "Taiwan Strait", lat: 24.4, lon: 119.4, wiki: "Taiwan_Strait", q: '"Taiwan Strait"' },
];

export default function Maritime() {
  const [tab, setTab] = useState<"map" | "ports" | "chokepoints">("map");
  const ports = useAsync(() => loadPorts(), []);
  const lanes = useAsync(() => loadShippingLanes(), []);
  const [view, setView] = useState<MapView | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [selected, setSelected] = useState<IntelItem | null>(null);
  const [aisReq, setAisReq] = useState(0);
  const [seamarks, setSeamarks] = useState(false);
  const [showLanes, setShowLanes] = useState(true);
  const ais = useAsync(() => getAisSnapshot(view!.bbox), [aisReq], { enabled: aisReq > 0 && !!view });
  const server = getServerStatus();

  const layers: MapLayer[] = useMemo(
    () => [
      { id: "ports", label: "Ports", color: "#2dd4bf", visible: true, items: (ports.data ?? []).map(portToItem), loading: ports.loading, error: ports.error, radius: (i) => (Number(i.facts?.[1]?.[1]) <= 6 ? 4 : 2.8) },
      { id: "ais", label: "Vessels (AIS snapshot)", color: "#a3e635", visible: aisReq > 0, items: ais.data ? ais.data.vessels.map((v) => vesselToItem(v, ais.data!.collectedAt)) : [], loading: ais.loading, error: ais.error, radius: () => 3, colorFor: (i) => vesselColor(i) },
      {
        id: "choke", label: "Chokepoints (reference)", color: "#f472b6", visible: true, radius: () => 6,
        items: CHOKEPOINTS.map((c) => ({ id: `choke-${c.name}`, layer: "chokepoints", name: c.name, lat: c.lat, lon: c.lon, description: "Major maritime chokepoint (geographic reference point). Use the news link to monitor current reporting.", sourceId: "wikipedia", sourceName: "Wikipedia (geographic reference)", sourceUrl: `https://en.wikipedia.org/wiki/${c.wiki}`, reliability: "community", freshness: "periodic", category: "Chokepoint", related: [{ label: "Latest news (World News)", url: `#/news?q=${encodeURIComponent(c.q)}` }] }) as IntelItem),
      },
    ],
    [ports.data, ports.loading, ports.error, ais.data, ais.loading, ais.error, aisReq],
  );
  const vesselTypes = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of ais.data?.vessels ?? []) m.set(shipTypeLabel(v.shipType), (m.get(shipTypeLabel(v.shipType)) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [ais.data]);

  return (
    <div>
      <PageHeader icon={<Ship className="size-5" />} title="Maritime Intelligence" subtitle="Ports, shipping lanes and maritime geography from open datasets, plus an on-demand terrestrial AIS snapshot when the server has a free AISStream key." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "map", label: "Maritime map" }, { id: "ports", label: "Port database", count: ports.data?.length }, { id: "chokepoints", label: "Chokepoints" }]} />
      {tab === "map" && (
        <div className="space-y-4 p-4 lg:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<RefreshCw className="size-4" />} onClick={() => setAisReq((n) => n + 1)} loading={ais.loading} disabled={!view || !server.ok}>
              Collect AIS snapshot for view
            </Button>
            <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" className="accent-cyan-500" checked={showLanes} onChange={(e) => setShowLanes(e.target.checked)} /> Shipping lanes</label>
            <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" className="accent-cyan-500" checked={seamarks} onChange={(e) => setSeamarks(e.target.checked)} /> OpenSeaMap sea marks (zoom 9+)</label>
            {ais.data && <span className="ml-auto text-xs text-muted">{ais.data.vessels.length} vessels from a {ais.data.seconds}s sample at {fmtTime(ais.data.collectedAt)}</span>}
          </div>
          {!server.ok && <Notice tone="warn">Vessel snapshots run on the Atelier server (Vercel function). This copy is running without a server, so only ports, lanes and sea marks are available.</Notice>}
          {server.ok && !server.ais?.configured && <Notice tone="warn">The server has no AISSTREAM_API_KEY. Create a free key at aisstream.io and add it to the Vercel project to enable vessel snapshots.</Notice>}
          <Notice>
            <span className="inline-flex items-center gap-1 font-medium"><ShieldCheck className="size-3.5" /> Privacy:</span> only Class A transponders (commercial shipping) are collected, sailing and pleasure craft are discarded on the server, and there is no owner lookup. A snapshot is a short sample, not continuous tracking.
          </Notice>
          <Card className="overflow-hidden">
            <div className="h-[560px]">
              <IntelMap layers={layers} selected={selected} onSelect={setSelected} onView={setView} onReady={setMap} initial={{ lat: 25, lon: 40, zoom: 3 }} tileOverlays={seamarks ? [STATIC_OVERLAYS.seamarks] : []}>
                {showLanes && lanes.data && <GeoJSON data={lanes.data} interactive={false} style={(f) => ({ color: "#0ea5e9", weight: f?.properties?.type === "Major" ? 2 : f?.properties?.type === "Middle" ? 1.1 : 0.6, opacity: 0.55 })} />}
              </IntelMap>
            </div>
            <SourceLine sources={["bundled", "ais"]} fetchedAt={ais.data?.collectedAt} extra={<span>Lanes: Benden (2022), CC BY 4.0, derived from the CIA Map of the World's Oceans.</span>} />
          </Card>
          {ais.data && (
            <Card>
              <CardHeader title="Vessel types in snapshot" subtitle="Type is known only once a vessel's static-data message arrives (broadcast every ~6 min)" />
              <BarList rows={vesselTypes} color="#a3e635" />
            </Card>
          )}
        </div>
      )}
      {tab === "ports" && <PortDb ports={ports.data} loading={ports.loading} error={ports.error} />}
      {tab === "chokepoints" && (
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:p-6 xl:grid-cols-3">
          {CHOKEPOINTS.map((c) => (
            <Card key={c.name} className="px-4 py-3">
              <div className="flex items-start gap-2">
                <Anchor className="mt-0.5 size-4 text-pink-300" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-text">{c.name}</div>
                  <div className="font-mono text-[11px] text-dim">{c.lat.toFixed(2)}, {c.lon.toFixed(2)}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <a href={`#/news?q=${encodeURIComponent(c.q)}`} className="inline-flex items-center gap-1 rounded border border-line-2 px-2 py-1 text-text hover:bg-raised"><Newspaper className="size-3" /> News</a>
                <button onClick={() => { setTab("map"); setTimeout(() => map?.flyTo([c.lat, c.lon], 8), 200); }} className="rounded border border-line-2 px-2 py-1 text-text hover:bg-raised">Show on map</button>
                <ExtLink href={`https://en.wikipedia.org/wiki/${c.wiki}`}>Background</ExtLink>
              </div>
            </Card>
          ))}
          <p className="text-xs text-dim sm:col-span-2 xl:col-span-3">Chokepoint coordinates are fixed geographic reference points. Current conditions (closures, incidents, traffic) must come from news and official notices, which the News link searches.</p>
        </div>
      )}
    </div>
  );
}

function vesselColor(i: IntelItem) {
  const t = i.facts?.find((f) => f[0] === "Type")?.[1] ?? "";
  if (t.startsWith("Tanker")) return "#f97316";
  if (t.startsWith("Cargo")) return "#a3e635";
  if (t.startsWith("Passenger")) return "#38bdf8";
  if (t.startsWith("Type not")) return "#94a3b8";
  return "#e879f9";
}

function PortDb({ ports, loading, error }: { ports?: Port[]; loading: boolean; error?: string }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Port | null>(null);
  const rows = useMemo(() => (ports ?? []).filter((p) => !q || (p.name + " " + (p.country ?? "")).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)), [ports, q]);
  const byCountry = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of ports ?? []) if (p.country) m.set(p.country, (m.get(p.country) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 15);
  }, [ports]);
  return (
    <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:p-6">
      <Card className="min-w-0">
        <div className="border-b border-line px-4 py-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search port or country" aria-label="Search ports" />
        </div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} />}
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 border-b border-line bg-panel text-[11px] uppercase tracking-wide text-dim">
              <tr><th className="px-4 py-2 font-medium">Port</th><th className="px-2 py-2 font-medium">Country (derived)</th><th className="px-2 py-2 font-medium">Rank</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.slice(0, 400).map((p) => (
                <tr key={p.name + p.lat} onClick={() => setSel(p)} className={cx("cursor-pointer hover:bg-raised", sel === p && "bg-cyan-500/8")}>
                  <td className="px-4 py-2 text-text">{p.name}</td>
                  <td className="px-2 py-2 text-muted">{p.country ?? "—"}</td>
                  <td className="px-2 py-2"><Badge tone={p.rank <= 5 ? "cyan" : "muted"}>{p.rank}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <SourceLine sources={["bundled"]} extra={<span>{fmtNum(rows.length)} ports · Country assigned by point-in-polygon on 1:110m boundaries (may be wrong for small islands)</span>} />
      </Card>
      <div className="space-y-4">
        {sel ? <PortDetail p={sel} /> : <Card><Empty icon={<Anchor className="size-8" />} title="Select a port" /></Card>}
        <Card>
          <CardHeader title="Ports by country" subtitle="Top 15 in dataset" />
          <BarList rows={byCountry} color="#2dd4bf" />
        </Card>
      </div>
    </div>
  );
}

function PortDetail({ p }: { p: Port }) {
  const wx = useAsync(() => getPointForecast(p.lat, p.lon), [p.name, p.lat]);
  return (
    <Card>
      <CardHeader title={p.name} subtitle={p.country} actions={<a href={`#/map?lat=${p.lat}&lon=${p.lon}&z=11`} className="text-xs text-cyan-300 hover:underline">On map →</a>} />
      <div className="space-y-3 px-4 py-3">
        <KV rows={[["Coordinates", `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`], ["Scale rank", String(p.rank)], ["Website (dataset)", p.website ? <ExtLink href={/^https?:/.test(p.website) ? p.website : `https://${p.website}`}>{p.website}</ExtLink> : "—"]]} />
        <div className="rounded-md border border-line bg-panel-2 px-3 py-2 text-[13px]">
          <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Conditions (model)</div>
          {wx.loading && <Loading className="py-2" />}
          {wx.error && <div className="text-xs text-rose-300">{wx.error}</div>}
          {wx.data && (
            <>
              {WMO[wx.data.current.code]} · {wx.data.current.temp.toFixed(1)} °C · wind {wx.data.current.wind.toFixed(0)} km/h
              <div className="text-[11px] text-dim">Open-Meteo, {fmtTime(wx.data.current.time)}</div>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <a href={`#/news?q=${encodeURIComponent(`"${p.name}" port`)}`} className="inline-flex items-center gap-1 rounded border border-line-2 px-2 py-1 hover:bg-raised"><Newspaper className="size-3" /> News about this port</a>
          <ExtLink href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=13/${p.lat}/${p.lon}`}>OpenStreetMap</ExtLink>
        </div>
      </div>
      <SourceLine sources={["bundled", "openmeteo"]} fetchedAt={wx.data?.fetchedAt} />
    </Card>
  );
}
