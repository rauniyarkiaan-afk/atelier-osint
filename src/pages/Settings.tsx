import { useEffect, useState } from "react";
import { Bot, Database, Download, KeyRound, Map as MapIcon, RefreshCw, Settings as SettingsIcon, ShieldCheck, Trash2, Upload, Info } from "lucide-react";
import { Badge, Button, Card, CardHeader, Checkbox, ErrorBox, ExtLink, Field, Input, Loading, Notice, PageHeader, Select, Tabs, confirmDialog, toast } from "../components/ui";
import { useSettings, updateSettings, resetSettings } from "../lib/settings";
import { SOURCES, useHealth, getServerStatus, hasProxy, ago, clearCache } from "../lib/net";
import { callAI } from "../lib/ai";
import { db, exportAll, importAll } from "../lib/db";
import { download, stamp } from "../lib/export";
import { loadManifest } from "../lib/sources/geo";
import { useAsync } from "../lib/hooks";
import { BASEMAPS } from "../lib/basemaps";
import { FreshnessBadge } from "../components/ui";

type Tab = "ai" | "sources" | "keys" | "map" | "privacy" | "about";

export default function SettingsPage({ params }: { params: URLSearchParams }) {
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) ?? "ai");
  useEffect(() => {
    const t = params.get("tab") as Tab | null;
    if (t) setTab(t);
  }, [params]);
  return (
    <div>
      <PageHeader icon={<SettingsIcon className="size-5" />} title="Settings" subtitle="Settings are saved in this browser. API keys you enter here are stored locally and sent only to the service they belong to." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "ai", label: "AI & server" }, { id: "sources", label: "Data sources" }, { id: "keys", label: "API keys" }, { id: "map", label: "Map & display" }, { id: "privacy", label: "Privacy & data" }, { id: "about", label: "About" }]} />
      <div className="max-w-5xl p-4 lg:p-6">
        {tab === "ai" && <AiSettings />}
        {tab === "sources" && <SourcesPanel />}
        {tab === "keys" && <Keys />}
        {tab === "map" && <MapSettings />}
        {tab === "privacy" && <Privacy />}
        {tab === "about" && <About />}
      </div>
    </div>
  );
}

function AiSettings() {
  const s = useSettings();
  const [server, setServer] = useState(getServerStatus());
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    void hasProxy().then(() => setServer(getServerStatus()));
  }, []);
  const run = async () => {
    setTesting(true);
    setTest(null);
    try {
      const r = await callAI([{ role: "user", content: "Reply with exactly: ATELIER INTELLIGENCE online." }], { maxTokens: 30 });
      setTest({ ok: true, text: `${r.text} — ${r.model}` });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader icon={<Bot className="size-4" />} title="Atelier AI connection" subtitle="Choose where ATELIER INTELLIGENCE sends prompts." />
        <div className="space-y-4 px-4 py-4">
          <div className="grid gap-2 sm:grid-cols-3">
            {([
              ["atelier", "Atelier AI server", "Uses this deployment's /api/intel with the same free Groq key as Atelier (GROQ_API_KEY), with Gemini as optional backup."],
              ["custom", "Custom endpoint", "Any OpenAI-compatible API called from your browser: local Ollama / LM Studio, or a provider key you own."],
              ["off", "Off", "No AI features. Everything else keeps working."],
            ] as const).map(([id, label, hint]) => (
              <button key={id} onClick={() => updateSettings({ aiMode: id })} className={"rounded-md border px-3 py-2.5 text-left " + (s.aiMode === id ? "border-cyan-500/50 bg-cyan-500/10" : "border-line-2 hover:bg-raised")}>
                <div className="text-sm font-medium text-text">{label}</div>
                <div className="mt-0.5 text-[11px] text-muted">{hint}</div>
              </button>
            ))}
          </div>
          {s.aiMode === "atelier" && (
            <div className="rounded-md border border-line bg-panel-2 px-3 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <span>Server:</span>
                <Badge tone={server.ok ? "ok" : "bad"}>{server.ok ? "reachable" : "not found"}</Badge>
                {server.ok && <><span>AI key:</span><Badge tone={server.ai?.configured ? "ok" : "warn"}>{server.ai?.configured ? server.ai.provider : "GROQ_API_KEY not set"}</Badge></>}
                {server.tokenRequired && <Badge tone="info">access token required</Badge>}
              </div>
              {server.ai?.models?.length ? <div className="mt-1 text-[11px] text-dim">Model fallback order: {server.ai.models.join(" → ")}</div> : null}
              {!server.ok && <p className="mt-1 text-xs text-muted">The /api routes run when the app is deployed on Vercel or started with <code className="font-mono">npm run dev</code>. A plain static host has no server, so use a custom endpoint there.</p>}
              {server.tokenRequired && <Field label="Access token (OSINT_ACCESS_TOKEN)" className="mt-2"><Input type="password" value={s.accessToken} onChange={(e) => updateSettings({ accessToken: e.target.value })} /></Field>}
            </div>
          )}
          {s.aiMode === "custom" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Base URL (OpenAI-compatible)" hint="Ollama: http://localhost:11434/v1 (start Ollama with OLLAMA_ORIGINS=*). Groq: https://api.groq.com/openai/v1"><Input value={s.aiBaseUrl} onChange={(e) => updateSettings({ aiBaseUrl: e.target.value })} /></Field>
              <Field label="Model"><Input value={s.aiModel} onChange={(e) => updateSettings({ aiModel: e.target.value })} placeholder="llama3.1 / llama-3.3-70b-versatile" /></Field>
              <Field label="API key (optional for local models)" hint="Stored only in this browser and sent only to the URL above."><Input type="password" value={s.aiKey} onChange={(e) => updateSettings({ aiKey: e.target.value })} /></Field>
            </div>
          )}
          <Field label={`Temperature: ${s.aiTemperature}`} hint="Lower = more literal and consistent (recommended for research).">
            <input type="range" min={0} max={1} step={0.1} value={s.aiTemperature} onChange={(e) => updateSettings({ aiTemperature: +e.target.value })} className="w-64 accent-cyan-500" />
          </Field>
          <div className="flex items-center gap-3">
            <Button icon={<RefreshCw className="size-4" />} onClick={run} loading={testing} disabled={s.aiMode === "off"}>Test connection</Button>
            {test && <span className={"text-xs " + (test.ok ? "text-emerald-300" : "text-rose-300")}>{test.text}</span>}
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Server environment variables (Vercel)" subtitle="Set these in the Vercel project → Settings → Environment Variables. None are required for the rest of the app." />
        <div className="overflow-x-auto px-4 py-3">
          <table className="w-full text-[12px]">
            <tbody className="divide-y divide-line">
              {[
                ["GROQ_API_KEY", "AI assistant and reports (free key at console.groq.com — the same key Atelier uses)"],
                ["GROQ_OSINT_MODELS", "Optional model list, comma separated (defaults to Atelier's balanced list)"],
                ["GEMINI_API_KEY", "Optional free backup model (aistudio.google.com)"],
                ["AISSTREAM_API_KEY", "Optional: vessel snapshots on the Maritime page (free at aisstream.io)"],
                ["OSINT_ACCESS_TOKEN", "Recommended for public deployments: requires a token for AI and proxy calls"],
              ].map(([k, v]) => (
                <tr key={k}><td className="py-1.5 pr-4 font-mono text-cyan-300">{k}</td><td className="py-1.5 text-muted">{v}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function SourcesPanel() {
  const health = useHealth();
  const manifest = useAsync(() => loadManifest(), []);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader icon={<Database className="size-4" />} title="Data source status" subtitle="Live health of every source this session has used. Nothing is substituted when a source fails." actions={<Button size="sm" icon={<RefreshCw className="size-3.5" />} onClick={() => { clearCache(); toast("Cache cleared; data reloads on next view"); }}>Clear cache</Button>} />
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="text-[10px] uppercase tracking-wide text-dim"><tr><th className="px-4 py-2 text-left font-medium">Source</th><th className="px-2 text-left font-medium">Freshness</th><th className="px-2 text-left font-medium">Status</th><th className="px-2 text-left font-medium">Last success</th><th className="px-4 text-left font-medium">Notes</th></tr></thead>
            <tbody className="divide-y divide-line">
              {Object.values(SOURCES).map((src) => {
                const h = health[src.id];
                return (
                  <tr key={src.id} className="align-top">
                    <td className="px-4 py-2"><ExtLink href={src.home}>{src.name}</ExtLink><div className="text-[10px] text-dim">{src.license}</div></td>
                    <td className="px-2 py-2"><FreshnessBadge f={src.freshness} /></td>
                    <td className="px-2 py-2">
                      {!h || h.status === "idle" ? <Badge tone="muted">not used yet</Badge> : h.status === "ok" ? <Badge tone="ok">ok{h.viaProxy ? " (via proxy)" : ""}</Badge> : h.status === "loading" ? <Badge tone="info">loading</Badge> : <Badge tone="bad">error</Badge>}
                      {h?.latencyMs !== undefined && <div className="mt-0.5 text-[10px] text-dim">{h.latencyMs} ms</div>}
                    </td>
                    <td className="px-2 py-2 text-muted">{h?.lastOk ? ago(h.lastOk) : "—"}</td>
                    <td className="max-w-md px-4 py-2 text-muted">{h?.status === "error" ? <span className="text-rose-300">{h.lastError}</span> : src.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Bundled reference datasets" subtitle="Static snapshots shipped with the app. Refresh with `npm run datasets` before deploying." />
        {manifest.loading && <Loading />}
        {manifest.error && <ErrorBox error={manifest.error} />}
        <ul className="divide-y divide-line">
          {(manifest.data ?? []).map((m) => (
            <li key={m.file} className="px-4 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-text">{m.title}</span><Badge tone="muted">snapshot {m.retrieved}</Badge><span className="text-[11px] text-dim">{(m.bytes / 1024).toFixed(0)} KB</span></div>
              <div className="text-[11px] text-muted">{m.source} · {m.license} · <ExtLink href={m.sourceUrl}>origin</ExtLink></div>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardHeader title="Map tile providers" />
        <ul className="divide-y divide-line">
          {BASEMAPS.map((b) => (
            <li key={b.id} className="px-4 py-2 text-[12px]"><span className="text-text">{b.label}</span> <span className="text-muted" dangerouslySetInnerHTML={{ __html: `— ${b.attribution}` }} />{b.note && <div className="text-[11px] text-dim">{b.note}</div>}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Keys() {
  const s = useSettings();
  return (
    <div className="space-y-4">
      <Notice>Core features need no keys. The optional keys below are free; ATELIER OSINT never asks for paid subscriptions.</Notice>
      <Card>
        <CardHeader icon={<KeyRound className="size-4" />} title="NASA FIRMS MAP_KEY" subtitle="Enables the satellite fire-detection layer." />
        <div className="space-y-2 px-4 py-4">
          <Field label="MAP_KEY" hint={<>Request one instantly and free at <ExtLink href="https://firms.modaps.eosdis.nasa.gov/api/map_key/">firms.modaps.eosdis.nasa.gov/api/map_key</ExtLink>. Without it, use EONET wildfire events or NASA Worldview instead.</>}>
            <Input type="password" value={s.firmsKey} onChange={(e) => updateSettings({ firmsKey: e.target.value.trim() })} className="max-w-md" />
          </Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Server-side keys" subtitle="AISStream (vessels) and Groq (AI) keys live on the server so they are never exposed to browsers. See AI & server for the variable names." />
      </Card>
      <Card>
        <CardHeader title="Article reader" />
        <div className="px-4 py-4">
          <Checkbox checked={s.articleReader} onChange={(v) => updateSettings({ articleReader: v })} label="Allow the third-party reader r.jina.ai when the Atelier server reader is unavailable" hint="When enabled, URLs you ask the assistant to read may be sent to r.jina.ai to extract article text. Off by default." />
        </div>
      </Card>
    </div>
  );
}

function MapSettings() {
  const s = useSettings();
  return (
    <Card>
      <CardHeader icon={<MapIcon className="size-4" />} title="Map & display" />
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
        <Field label="Default base map"><Select value={s.basemap} onChange={(e) => updateSettings({ basemap: e.target.value as typeof s.basemap })} className="w-full">{BASEMAPS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>
        <Field label="Earthquake feed (Global Map)">
          <Select value={s.quakeFeed} onChange={(e) => updateSettings({ quakeFeed: e.target.value as typeof s.quakeFeed })} className="w-full">
            <option value="all_day">All magnitudes, past day</option>
            <option value="2.5_day">M2.5+, past day</option>
            <option value="4.5_week">M4.5+, past week</option>
            <option value="significant_month">Significant, past month</option>
          </Select>
        </Field>
        <Field label="Flight data provider"><Select value={s.flightProvider} onChange={(e) => updateSettings({ flightProvider: e.target.value as typeof s.flightProvider })} className="w-full"><option value="opensky">OpenSky Network (anonymous)</option><option value="adsblol">adsb.lol (ODbL)</option></Select></Field>
        <Field label="Auto-refresh live panels" hint="Applies to dashboards; map layers refresh on demand."><Select value={String(s.autoRefreshMin)} onChange={(e) => updateSettings({ autoRefreshMin: +e.target.value })} className="w-full"><option value="0">Off</option><option value="5">Every 5 minutes</option><option value="15">Every 15 minutes</option><option value="30">Every 30 minutes</option></Select></Field>
        <Field label="Home view (lat, lon, zoom)">
          <div className="flex gap-2">
            <Input type="number" value={s.homeView.lat} onChange={(e) => updateSettings({ homeView: { ...s.homeView, lat: +e.target.value } })} aria-label="Latitude" />
            <Input type="number" value={s.homeView.lon} onChange={(e) => updateSettings({ homeView: { ...s.homeView, lon: +e.target.value } })} aria-label="Longitude" />
            <Input type="number" value={s.homeView.zoom} onChange={(e) => updateSettings({ homeView: { ...s.homeView, zoom: +e.target.value } })} aria-label="Zoom" className="w-20" />
          </div>
        </Field>
        <div className="flex items-end"><Button variant="ghost" onClick={async () => { if (await confirmDialog("Reset all settings to defaults? Research data is not affected.", false)) { resetSettings(); toast("Settings reset"); } }}>Reset all settings</Button></div>
      </div>
    </Card>
  );
}

function Privacy() {
  const counts = useAsync(async () => Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.count()] as const))), []);
  const backup = async () => download(`atelier-osint-backup-${stamp()}.json`, JSON.stringify(await exportAll(), null, 2), "application/json");
  const restore = async (f: File) => {
    try {
      const n = await importAll(JSON.parse(await f.text()));
      toast(`Restored ${n} records`);
      counts.reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const wipe = async () => {
    if (!(await confirmDialog("Permanently delete ALL projects, evidence (including attached files), graph data, reports and conversations stored in this browser? Export a backup first if you need it."))) return;
    await Promise.all(db.tables.map((t) => t.clear()));
    toast("All local research data deleted");
    counts.reload();
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader icon={<Database className="size-4" />} title="Your research data" subtitle="Stored in IndexedDB in this browser only. It is not uploaded, synced or shared." />
        <div className="space-y-3 px-4 py-4">
          <div className="flex flex-wrap gap-2 text-[12px]">{counts.data && Object.entries(counts.data).map(([k, v]) => <Badge key={k} tone="muted">{k}: {v}</Badge>)}</div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Download className="size-4" />} onClick={backup}>Download full backup (JSON)</Button>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line-2 px-3.5 text-sm hover:bg-raised"><Upload className="size-4" /> Restore backup<input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} /></label>
            <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={wipe}>Delete all local data</Button>
          </div>
          <p className="text-[11px] text-dim">Backups include text and metadata; attached files (images, PDFs) stay in this browser and are listed as "hasFile". Download files individually from the Evidence Library.</p>
        </div>
      </Card>
      <Card>
        <CardHeader icon={<ShieldCheck className="size-4" />} title="Responsible OSINT policy" subtitle="Built into the platform, not just written down" />
        <ul className="list-disc space-y-1.5 py-3 pl-9 pr-4 text-[13px] text-text/90">
          <li>Only publicly accessible, legally reusable sources are queried; no logins to third-party accounts and no restricted systems.</li>
          <li>Aircraft: all public ADS-B traffic is shown (commercial, private, military, helicopters) with registration and type, except aircraft whose owners opted out of public display (FAA LADD/PIA). Owner names are never looked up.</li>
          <li>Vessels: only commercial Class A AIS transponders; sailing and pleasure craft are discarded server-side; snapshots are short samples, not tracking.</li>
          <li>No facial recognition, licence-plate recognition, people search, or personal-data enrichment exists in this application.</li>
          <li>Domain lookups show registrar and dates only; registrant contact data is never displayed.</li>
          <li>The AI assistant refuses to identify, locate or profile private individuals and labels its own analysis separately from sourced facts.</li>
          <li>The relationship graph is for organisations, institutions, places, events, documents and infrastructure.</li>
        </ul>
      </Card>
    </div>
  );
}

function About() {
  return (
    <Card>
      <CardHeader icon={<Info className="size-4" />} title="ATELIER OSINT" subtitle="Part of the Atelier AI ecosystem" />
      <div className="space-y-2 px-4 py-4 text-[13px] text-text/90">
        <p>A free, open-source intelligence research platform combining a global map of public data feeds, investigation workspaces, evidence management, a relationship graph and the ATELIER INTELLIGENCE assistant.</p>
        <p>Built with React, TypeScript, Tailwind CSS, Leaflet, Recharts, Cytoscape.js, Dexie (IndexedDB) and jsPDF. AI runs on Atelier's free Groq/Gemini setup or any OpenAI-compatible endpoint.</p>
        <p className="text-muted">Version 1.0.0. Data attribution for each source is listed under Data sources.</p>
      </div>
    </Card>
  );
}
