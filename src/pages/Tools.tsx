import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, Calculator, ClipboardCheck, ExternalLink, FileSearch, Fingerprint, Globe, ImageIcon, Layers, Network, Search, Wrench } from "lucide-react";
import { Badge, Button, Card, CardHeader, Checkbox, Empty, ErrorBox, ExtLink, Field, Input, KV, Loading, Notice, PageHeader, Select, SourceLine, Tabs, cx } from "../components/ui";
import { openSaveEvidence } from "../components/SaveEvidence";
import { TOOLS, CATEGORIES, type Tool } from "../lib/toolsDirectory";
import { rdapDomain, dnsLookup, waybackClosest, DNS_TYPES } from "../lib/sources/web";
import { sha256 } from "../lib/db";
import { fmtTime } from "../lib/net";

type BuiltIn = "exif" | "compare" | "hash" | "pdf" | "coords" | "rdap" | "dns" | "wayback" | "credibility";
const BUILTINS: { id: BuiltIn; label: string; icon: React.ReactNode; cat: Tool["category"] }[] = [
  { id: "exif", label: "Image metadata inspector", icon: <ImageIcon className="size-4" />, cat: "image" },
  { id: "compare", label: "Image comparison", icon: <Layers className="size-4" />, cat: "image" },
  { id: "coords", label: "Coordinate converter", icon: <Calculator className="size-4" />, cat: "geo" },
  { id: "rdap", label: "Domain registration (RDAP)", icon: <Globe className="size-4" />, cat: "web" },
  { id: "dns", label: "DNS lookup", icon: <Network className="size-4" />, cat: "web" },
  { id: "wayback", label: "Website history (Wayback)", icon: <Archive className="size-4" />, cat: "web" },
  { id: "pdf", label: "PDF / document metadata", icon: <FileSearch className="size-4" />, cat: "docs" },
  { id: "hash", label: "File fingerprint (SHA-256)", icon: <Fingerprint className="size-4" />, cat: "docs" },
  { id: "credibility", label: "Source credibility checklist", icon: <ClipboardCheck className="size-4" />, cat: "verify" },
];

export default function Tools({ params }: { params: URLSearchParams }) {
  const [tab, setTab] = useState<"builtin" | "directory">((params.get("tab") as "directory") ?? "builtin");
  const [tool, setTool] = useState<BuiltIn>((params.get("tool") as BuiltIn) ?? "exif");
  return (
    <div>
      <PageHeader icon={<Wrench className="size-5" />} title="OSINT Research Tools" subtitle="Built-in tools run inside ATELIER OSINT (files you inspect never leave your browser). The directory links to free external tools; those are links only, not integrations." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "builtin", label: "Built-in tools", count: BUILTINS.length }, { id: "directory", label: "Tool directory", count: TOOLS.length }]} />
      {tab === "builtin" ? (
        <div className="grid gap-4 p-4 lg:grid-cols-[240px_minmax(0,1fr)] lg:p-6">
          <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Built-in tools">
            {BUILTINS.map((b) => (
              <button key={b.id} onClick={() => setTool(b.id)} className={cx("flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-left text-[13px]", tool === b.id ? "bg-cyan-500/10 text-cyan-200" : "text-muted hover:bg-raised hover:text-text")}>
                {b.icon} {b.label}
              </button>
            ))}
          </nav>
          <div className="min-w-0">
            {tool === "exif" && <ExifTool />}
            {tool === "compare" && <CompareTool />}
            {tool === "coords" && <CoordTool />}
            {tool === "rdap" && <RdapTool />}
            {tool === "dns" && <DnsTool />}
            {tool === "wayback" && <WaybackTool />}
            {tool === "pdf" && <PdfTool />}
            {tool === "hash" && <HashTool />}
            {tool === "credibility" && <CredibilityTool />}
          </div>
        </div>
      ) : (
        <Directory onOpenBuiltin={(id) => { setTab("builtin"); setTool(id as BuiltIn); }} />
      )}
    </div>
  );
}

function Directory({ onOpenBuiltin }: { onOpenBuiltin: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const rows = useMemo(() => TOOLS.filter((t) => (cat === "all" || t.category === cat) && (!q || (t.name + t.description + t.use).toLowerCase().includes(q.toLowerCase()))), [q, cat]);
  const internal: Record<string, string> = { map: "#/map", news: "#/news", infrastructure: "#/infrastructure" };
  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap gap-2">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-dim" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tools" className="w-64 pl-8" aria-label="Search tools" /></div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="all">All categories</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      <Notice>External tools are independent services with their own terms and privacy policies. Use them for public-interest research on events, places, organisations and content — not to identify, locate or profile private individuals.</Notice>
      {(Object.keys(CATEGORIES) as Tool["category"][]).filter((c) => cat === "all" || c === cat).map((c) => {
        const list = rows.filter((t) => t.category === c);
        if (!list.length) return null;
        return (
          <section key={c}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-dim">{CATEGORIES[c]}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((t) => (
                <Card key={t.name} className="flex flex-col px-4 py-3">
                  <div className="flex items-start gap-2">
                    <a href={t.url} target="_blank" rel="noreferrer noopener" className="flex-1 font-medium text-text hover:text-cyan-200">{t.name}</a>
                    <Badge tone={t.availability === "Free" ? "ok" : "info"}>{t.availability}</Badge>
                  </div>
                  <p className="mt-1 text-[13px] text-text/85">{t.description}</p>
                  <p className="mt-2 flex-1 text-[12px] text-muted"><span className="text-dim">Legitimate use: </span>{t.use}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone="muted" title="This tool is not integrated; the link opens the official website.">External link</Badge>
                    <ExtLink href={t.url} className="text-[11px]">{t.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</ExtLink>
                    {t.builtin && (internal[t.builtin] ? <a href={internal[t.builtin]} className="ml-auto text-[11px] text-cyan-300 hover:underline">Related module →</a> : <button onClick={() => onOpenBuiltin(t.builtin!)} className="ml-auto text-[11px] text-cyan-300 hover:underline">Built-in equivalent →</button>)}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function FileDrop({ accept, onFile, label }: { accept: string; onFile: (f: File) => void; label: string }) {
  const [over, setOver] = useState(false);
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }} className={cx("flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center text-sm", over ? "border-cyan-400 bg-cyan-500/5" : "border-line-2 text-muted hover:border-cyan-500/50")}>
      {label}
      <span className="mt-1 text-[11px] text-dim">Processed locally in your browser · nothing is uploaded</span>
      <input type="file" accept={accept} className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
    </label>
  );
}

function ExifTool() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);
  const [err, setErr] = useState("");
  const [hash, setHash] = useState("");
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    setErr("");
    setMeta(null);
    void sha256(file).then(setHash);
    import("exifr").then((m) => m.default.parse(file, { tiff: true, exif: true, gps: true, iptc: true, xmp: true, icc: false }).then((x) => setMeta(x ?? {})).catch((e) => setErr(String(e?.message ?? e))));
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const gps = meta && typeof meta.latitude === "number" ? { lat: meta.latitude as number, lon: meta.longitude as number } : null;
  return (
    <Card>
      <CardHeader icon={<ImageIcon className="size-4" />} title="Image metadata inspector" subtitle="Reads EXIF, IPTC, XMP and GPS tags from photos (JPEG, HEIC, TIFF, PNG, WebP)." />
      <div className="space-y-4 px-4 py-4">
        <FileDrop accept="image/*" onFile={setFile} label="Drop an image or click to choose" />
        {err && <ErrorBox error={err} className="m-0" />}
        {file && (
          <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            <img src={url} alt="Selected" className="max-h-60 w-full rounded border border-line object-contain" />
            <div className="space-y-3">
              <KV rows={[["File", file.name], ["Size", `${(file.size / 1024).toFixed(0)} KB`], ["Type", file.type || "unknown"], ["SHA-256", <span className="break-all font-mono text-[11px]">{hash || "…"}</span>]]} />
              {meta && Object.keys(meta).length === 0 && <Notice>No embedded metadata found. Social networks and messaging apps usually strip it on upload.</Notice>}
              {gps && <Notice tone="warn">This image contains GPS coordinates ({gps.lat.toFixed(5)}, {gps.lon.toFixed(5)}). Metadata can be edited; confirm a location visually. <a className="underline" href={`#/map?lat=${gps.lat}&lon=${gps.lon}&z=14`}>View on map</a></Notice>}
              <Button size="sm" icon={<Archive className="size-3.5" />} onClick={() => openSaveEvidence({ title: `Image: ${file.name}`, kind: "image", source: "Analyst upload", description: `Metadata summary: ${meta ? Object.entries(meta).filter(([, v]) => typeof v !== "object" || v instanceof Date).slice(0, 12).map(([k, v]) => `${k}=${v instanceof Date ? v.toISOString() : v}`).join("; ") : "n/a"}`, lat: gps?.lat, lon: gps?.lon })}>Save to evidence (attach file in dialog)</Button>
            </div>
          </div>
        )}
        {meta && Object.keys(meta).length > 0 && (
          <div className="max-h-96 overflow-auto rounded-md border border-line">
            <table className="w-full text-[12px]">
              <tbody className="divide-y divide-line">
                {Object.entries(meta).map(([k, v]) => (
                  <tr key={k}><td className="w-1/3 px-3 py-1.5 text-muted">{k}</td><td className="break-all px-3 py-1.5 font-mono text-text">{v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v).slice(0, 200) : String(v)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-dim">Use metadata as a lead (camera model, editing software, capture time) and corroborate it with visual and contextual evidence.</p>
      </div>
    </Card>
  );
}

function CompareTool() {
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("");
  const [mode, setMode] = useState<"slider" | "difference" | "side">("slider");
  const [pos, setPos] = useState(50);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (mode !== "difference" || !a || !b || !canvas.current) return;
    const ia = new Image();
    const ib = new Image();
    let loaded = 0;
    const draw = () => {
      if (++loaded < 2 || !canvas.current) return;
      const w = Math.min(ia.naturalWidth, 1600);
      const h = Math.round((ia.naturalHeight / ia.naturalWidth) * w);
      const c = canvas.current;
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(ia, 0, 0, w, h);
      ctx.globalCompositeOperation = "difference";
      ctx.drawImage(ib, 0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
    };
    ia.onload = draw;
    ib.onload = draw;
    ia.src = a;
    ib.src = b;
  }, [a, b, mode]);
  const pick = (set: (s: string) => void) => (f: File) => set(URL.createObjectURL(f));
  return (
    <Card>
      <CardHeader icon={<Layers className="size-4" />} title="Image comparison" subtitle="Compare two images (e.g., before/after satellite views, or a suspected edited copy against an original)." actions={<Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="h-8 text-xs" aria-label="Mode"><option value="slider">Swipe</option><option value="difference">Difference</option><option value="side">Side by side</option></Select>} />
      <div className="space-y-4 px-4 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FileDrop accept="image/*" onFile={pick(setA)} label={a ? "Image A loaded — replace" : "Image A"} />
          <FileDrop accept="image/*" onFile={pick(setB)} label={b ? "Image B loaded — replace" : "Image B"} />
        </div>
        {a && b && mode === "slider" && (
          <div>
            <div className="relative overflow-hidden rounded border border-line">
              <img src={b} alt="Image B" className="block w-full" />
              <div className="absolute inset-0 overflow-hidden" style={{ width: `${pos}%` }}>
                <img src={a} alt="Image A" className="block max-w-none" style={{ width: `${10000 / Math.max(pos, 1)}%` }} />
              </div>
              <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-cyan-400" style={{ left: `${pos}%` }} />
            </div>
            <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(+e.target.value)} className="mt-2 w-full accent-cyan-500" aria-label="Swipe position" />
          </div>
        )}
        {a && b && mode === "difference" && <canvas ref={canvas} className="w-full rounded border border-line" aria-label="Difference image" />}
        {a && b && mode === "side" && <div className="grid gap-2 sm:grid-cols-2"><img src={a} alt="A" className="w-full rounded border border-line" /><img src={b} alt="B" className="w-full rounded border border-line" /></div>}
        <p className="text-[11px] text-dim">Difference mode shows changed pixels as bright areas; images should have the same framing. Image B is scaled to Image A's size.</p>
      </div>
    </Card>
  );
}

function toDMS(v: number, pos: string, neg: string) {
  const s = v < 0 ? neg : pos;
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const sec = ((a - d - m / 60) * 3600).toFixed(2);
  return `${d}° ${m}′ ${sec}″ ${s}`;
}
function parseCoord(input: string): { lat: number; lon: number } | null {
  const t = input.trim();
  const dd = /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/.exec(t);
  if (dd) return { lat: +dd[1], lon: +dd[2] };
  const re = /(\d+(?:\.\d+)?)\s*[°d\s]\s*(?:(\d+(?:\.\d+)?)\s*['′m\s]\s*)?(?:(\d+(?:\.\d+)?)\s*["″s]?\s*)?([NSEW])/gi;
  const parts = [...t.matchAll(re)];
  if (parts.length === 2) {
    const conv = (m: RegExpMatchArray) => (+m[1] + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600) * (/[SW]/i.test(m[4]) ? -1 : 1);
    const [p1, p2] = parts;
    const lat = /[NS]/i.test(p1[4]) ? conv(p1) : conv(p2);
    const lon = /[EW]/i.test(p2[4]) ? conv(p2) : conv(p1);
    return { lat, lon };
  }
  return null;
}
function CoordTool() {
  const [input, setInput] = useState("48.8584, 2.2945");
  const c = parseCoord(input);
  const valid = c && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180;
  return (
    <Card>
      <CardHeader icon={<Calculator className="size-4" />} title="Coordinate converter" subtitle="Decimal degrees ⇄ degrees-minutes-seconds, with links to open the point in map services." />
      <div className="space-y-3 px-4 py-4">
        <Field label="Coordinates" hint={'Examples: 48.8584, 2.2945  ·  48°51′30″N 2°17′40″E'}><Input value={input} onChange={(e) => setInput(e.target.value)} /></Field>
        {!valid ? <div className="text-xs text-rose-300">Couldn't parse coordinates.</div> : (
          <>
            <KV rows={[["Decimal degrees", <span className="font-mono">{c!.lat.toFixed(6)}, {c!.lon.toFixed(6)}</span>], ["DMS", <span className="font-mono">{toDMS(c!.lat, "N", "S")}, {toDMS(c!.lon, "E", "W")}</span>], ["Precision", "6 decimals ≈ 0.1 m"]]} />
            <div className="flex flex-wrap gap-3 text-xs">
              <a href={`#/map?lat=${c!.lat}&lon=${c!.lon}&z=14`} className="text-cyan-300 hover:underline">Open in ATELIER map →</a>
              <ExtLink href={`https://www.openstreetmap.org/?mlat=${c!.lat}&mlon=${c!.lon}#map=16/${c!.lat}/${c!.lon}`}>OpenStreetMap</ExtLink>
              <ExtLink href={`https://earth.google.com/web/@${c!.lat},${c!.lon},500a,1000d,35y,0h,0t,0r`}>Google Earth</ExtLink>
              <ExtLink href={`https://www.suncalc.org/#/${c!.lat},${c!.lon},15/null/null/null/null`}>SunCalc</ExtLink>
              <ExtLink href={`https://browser.dataspace.copernicus.eu/?lat=${c!.lat}&lng=${c!.lon}&zoom=13`}>Copernicus Browser</ExtLink>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function useRun<T>() {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const run = async (fn: () => Promise<T>) => {
    setLoading(true);
    setErr("");
    try {
      setData(await fn());
    } catch (e) {
      setErr((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  };
  return { data, err, loading, run };
}

function RdapTool() {
  const [d, setD] = useState("");
  const r = useRun<Awaited<ReturnType<typeof rdapDomain>>>();
  return (
    <Card>
      <CardHeader icon={<Globe className="size-4" />} title="Domain registration (RDAP)" subtitle="Official registry data: registration and expiry dates, registrar, status and name servers. Personal contact data is not shown." />
      <form className="flex gap-2 px-4 pt-4" onSubmit={(e) => { e.preventDefault(); void r.run(() => rdapDomain(d)); }}>
        <Input value={d} onChange={(e) => setD(e.target.value)} placeholder="example.org" aria-label="Domain" />
        <Button variant="primary" type="submit" loading={r.loading}>Look up</Button>
      </form>
      <div className="px-4 py-4">
        {r.err && <ErrorBox error={r.err} className="m-0" />}
        {r.data && (
          <div className="space-y-3">
            <KV rows={[["Domain", r.data.domain], ["Registrar", r.data.registrar ?? "—"], ...r.data.events.map((e) => [e.action, fmtTime(e.date)] as [string, string]), ["Status", r.data.status.join(", ") || "—"], ["Name servers", r.data.nameservers.join(", ") || "—"], ["DNSSEC", r.data.dnssec === undefined ? "—" : r.data.dnssec ? "signed" : "unsigned"]]} />
            <Button size="sm" icon={<Archive className="size-3.5" />} onClick={() => openSaveEvidence({ title: `RDAP record: ${r.data!.domain}`, kind: "reference", source: "RDAP via rdap.org", url: r.data!.url, description: `Registrar: ${r.data!.registrar ?? "—"}. ${r.data!.events.map((e) => `${e.action}: ${e.date}`).join("; ")}. Name servers: ${r.data!.nameservers.join(", ")}.`, verification: "verified" })}>Save to evidence</Button>
          </div>
        )}
      </div>
      <SourceLine sources={["rdap"]} fetchedAt={r.data?.fetchedAt} url={r.data?.url} />
    </Card>
  );
}

function DnsTool() {
  const [d, setD] = useState("");
  const [types, setTypes] = useState<string[]>(["A", "AAAA", "MX", "NS", "TXT"]);
  const r = useRun<Awaited<ReturnType<typeof dnsLookup>>[]>();
  return (
    <Card>
      <CardHeader icon={<Network className="size-4" />} title="DNS lookup" subtitle="Live public DNS records via Google Public DNS (DNS-over-HTTPS)." />
      <form className="space-y-3 px-4 pt-4" onSubmit={(e) => { e.preventDefault(); void r.run(() => Promise.all(types.map((t) => dnsLookup(d, t as (typeof DNS_TYPES)[number])))); }}>
        <div className="flex gap-2"><Input value={d} onChange={(e) => setD(e.target.value)} placeholder="example.org" aria-label="Domain" /><Button variant="primary" type="submit" loading={r.loading}>Resolve</Button></div>
        <div className="flex flex-wrap gap-3">{DNS_TYPES.map((t) => <Checkbox key={t} checked={types.includes(t)} onChange={(v) => setTypes((s) => (v ? [...s, t] : s.filter((x) => x !== t)))} label={t} />)}</div>
      </form>
      <div className="space-y-3 px-4 py-4">
        {r.err && <ErrorBox error={r.err} className="m-0" />}
        {r.data?.map((res) => (
          <div key={res.type}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-dim">{res.type} {res.status !== 0 && <Badge tone="warn">status {res.status === 3 ? "NXDOMAIN" : res.status}</Badge>}</div>
            {res.answers.length ? <ul className="mt-1 space-y-0.5 font-mono text-[12px]">{res.answers.map((a, i) => <li key={i} className="break-all text-text">{a.data} <span className="text-dim">TTL {a.TTL}</span></li>)}</ul> : <div className="text-xs text-muted">No records</div>}
          </div>
        ))}
      </div>
      <SourceLine sources={["dns"]} fetchedAt={r.data?.[0]?.fetchedAt} />
    </Card>
  );
}

function WaybackTool() {
  const [u, setU] = useState("");
  const [ts, setTs] = useState("");
  const r = useRun<Awaited<ReturnType<typeof waybackClosest>>>();
  return (
    <Card>
      <CardHeader icon={<Archive className="size-4" />} title="Website history" subtitle="Find the archived snapshot closest to a date in the Internet Archive's Wayback Machine." />
      <form className="grid gap-2 px-4 pt-4 sm:grid-cols-[minmax(0,1fr)_160px_auto]" onSubmit={(e) => { e.preventDefault(); void r.run(() => waybackClosest(u, ts.replace(/-/g, ""))); }}>
        <Input value={u} onChange={(e) => setU(e.target.value)} placeholder="https://example.org/page" aria-label="URL" />
        <Input type="date" value={ts} onChange={(e) => setTs(e.target.value)} aria-label="Closest to date" />
        <Button variant="primary" type="submit" loading={r.loading}>Find snapshot</Button>
      </form>
      <div className="px-4 py-4 text-[13px]">
        {r.err && <ErrorBox error={r.err} className="m-0" />}
        {r.data && (r.data.closest ? (
          <div className="space-y-2">
            <KV rows={[["Snapshot time", r.data.closest.timestamp.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, "$1-$2-$3 $4:$5 UTC")], ["HTTP status when archived", r.data.closest.status], ["Snapshot", <ExtLink href={r.data.closest.url}>{r.data.closest.url}</ExtLink>]]} />
            <div className="flex flex-wrap gap-3 text-xs"><ExtLink href={`https://web.archive.org/web/*/${u}`}>All captures</ExtLink><ExtLink href={`https://web.archive.org/save/${u}`}>Archive this page now</ExtLink></div>
          </div>
        ) : <Empty title="No archived snapshot found"><ExtLink href={`https://web.archive.org/save/${u}`}>Archive it now</ExtLink></Empty>)}
      </div>
      <SourceLine sources={["wayback"]} fetchedAt={r.data?.fetchedAt} />
    </Card>
  );
}

function PdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const r = useRun<{ fields: [string, string][]; pages: number; hash: string }>();
  useEffect(() => {
    if (!file) return;
    void r.run(async () => {
      const buf = await file.arrayBuffer();
      const hash = await sha256(file);
      if (!/pdf/i.test(file.type) && !file.name.toLowerCase().endsWith(".pdf")) return { fields: [["Name", file.name], ["Type", file.type || "unknown"], ["Size", `${(file.size / 1024).toFixed(0)} KB`], ["Last modified (file system)", new Date(file.lastModified).toISOString()]], pages: 0, hash };
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
      const d = (x?: Date) => (x ? x.toISOString() : "—");
      const text = new TextDecoder("latin1").decode(new Uint8Array(buf).slice(0, 2048));
      return {
        pages: pdf.getPageCount(),
        hash,
        fields: [
          ["Title", pdf.getTitle() ?? "—"], ["Author", pdf.getAuthor() ?? "—"], ["Subject", pdf.getSubject() ?? "—"], ["Keywords", pdf.getKeywords() ?? "—"],
          ["Creator (authoring app)", pdf.getCreator() ?? "—"], ["Producer (PDF library)", pdf.getProducer() ?? "—"], ["Created", d(pdf.getCreationDate())], ["Modified", d(pdf.getModificationDate())],
          ["PDF version", /%PDF-(\d\.\d)/.exec(text)?.[1] ?? "—"], ["Pages", String(pdf.getPageCount())], ["Incremental updates (%%EOF count)", String((new TextDecoder("latin1").decode(new Uint8Array(buf)).match(/%%EOF/g) ?? []).length)],
        ] as [string, string][],
      };
    });
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card>
      <CardHeader icon={<FileSearch className="size-4" />} title="PDF / document metadata" subtitle="Reads the document information dictionary of PDFs (author, software, dates) and file properties of other documents." />
      <div className="space-y-4 px-4 py-4">
        <FileDrop accept=".pdf,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" onFile={setFile} label="Drop a PDF or document" />
        {r.loading && <Loading />}
        {r.err && <ErrorBox error={r.err} className="m-0" />}
        {r.data && (
          <>
            <KV rows={[...r.data.fields, ["SHA-256", <span className="break-all font-mono text-[11px]">{r.data.hash}</span>]]} />
            <Notice>More than one %%EOF marker means the PDF was edited after creation (incremental save). Author and dates are self-reported and can be changed.</Notice>
            <Button size="sm" icon={<Archive className="size-3.5" />} onClick={() => openSaveEvidence({ title: `Document: ${file!.name}`, kind: "document", source: "Analyst upload", description: r.data!.fields.map(([k, v]) => `${k}: ${v}`).join("; ") })}>Save to evidence (attach file in dialog)</Button>
          </>
        )}
      </div>
    </Card>
  );
}

function HashTool() {
  const [rows, setRows] = useState<{ name: string; size: number; hash: string }[]>([]);
  const [compare, setCompare] = useState("");
  const add = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      const h = await sha256(f);
      setRows((r) => [...r, { name: f.name, size: f.size, hash: h }]);
    }
  };
  return (
    <Card>
      <CardHeader icon={<Fingerprint className="size-4" />} title="File fingerprint (SHA-256)" subtitle="Hash files to document integrity or check whether two files are identical." />
      <div className="space-y-4 px-4 py-4">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-line-2 px-4 py-6 text-sm text-muted hover:border-cyan-500/50">
          Choose one or more files
          <input type="file" multiple className="hidden" onChange={(e) => e.target.files && add(e.target.files)} />
        </label>
        <Field label="Compare against a known hash (optional)"><Input value={compare} onChange={(e) => setCompare(e.target.value.trim().toLowerCase())} placeholder="Paste a SHA-256 hash" className="font-mono text-xs" /></Field>
        {rows.length > 0 && (
          <ul className="divide-y divide-line rounded-md border border-line">
            {rows.map((r, i) => (
              <li key={i} className="px-3 py-2 text-[12px]">
                <div className="flex items-center gap-2"><span className="text-text">{r.name}</span><span className="text-dim">{(r.size / 1024).toFixed(0)} KB</span>{compare && <Badge tone={compare === r.hash ? "ok" : "bad"}>{compare === r.hash ? "match" : "no match"}</Badge>}{rows.some((x, k) => k !== i && x.hash === r.hash) && <Badge tone="info">duplicate of another file</Badge>}</div>
                <div className="break-all font-mono text-muted">{r.hash}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

const CRED = [
  { k: "identified", q: "The author or publisher is clearly identified", w: 2 },
  { k: "primary", q: "It is a primary source, or links to the primary source", w: 3 },
  { k: "date", q: "Publication date is clear and recent enough for the claim", w: 1 },
  { k: "corroborated", q: "At least one independent source reports the same facts", w: 3 },
  { k: "evidence", q: "Claims are backed by documents, data or verifiable media", w: 2 },
  { k: "track", q: "The outlet has a corrections policy / good track record", w: 1 },
  { k: "neutral", q: "Language is factual rather than emotive or sensational", w: 1 },
  { k: "conflict", q: "No obvious conflict of interest or advocacy purpose", w: 1 },
  { k: "consistent", q: "Details (places, times, names of organisations) are internally consistent", w: 2 },
  { k: "notdebunked", q: "Not contradicted by fact-checks or official records", w: 2 },
];
function CredibilityTool() {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const total = CRED.reduce((s, c) => s + c.w, 0);
  const score = CRED.reduce((s, c) => s + (checks[c.k] ? c.w : 0), 0);
  const pct = Math.round((score / total) * 100);
  const verdict = pct >= 75 ? { t: "Strong — usable with normal caution", tone: "ok" as const } : pct >= 45 ? { t: "Mixed — corroborate before relying on it", tone: "warn" as const } : { t: "Weak — treat as unverified", tone: "bad" as const };
  return (
    <Card>
      <CardHeader icon={<ClipboardCheck className="size-4" />} title="Source credibility checklist" subtitle="A structured assessment you can attach to evidence. It guides judgement; it does not replace it." />
      <div className="space-y-3 px-4 py-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Source name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Outlet or publisher" /></Field>
          <Field label="URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></Field>
        </div>
        <div className="space-y-2">{CRED.map((c) => <Checkbox key={c.k} checked={!!checks[c.k]} onChange={(v) => setChecks((s) => ({ ...s, [c.k]: v }))} label={c.q} hint={`weight ${c.w}`} />)}</div>
        <div className="flex items-center gap-3 rounded-md border border-line bg-panel-2 px-3 py-2">
          <div className="font-mono text-2xl text-cyan-300">{pct}%</div>
          <Badge tone={verdict.tone}>{verdict.t}</Badge>
        </div>
        <Button size="sm" icon={<Archive className="size-3.5" />} disabled={!name && !url} onClick={() => openSaveEvidence({ title: `Credibility assessment: ${name || url}`, kind: "note", source: name || "Analyst assessment", url: url || undefined, description: `Checklist score ${pct}% (${verdict.t}).\nMet: ${CRED.filter((c) => checks[c.k]).map((c) => c.q).join("; ") || "none"}.\nNot met: ${CRED.filter((c) => !checks[c.k]).map((c) => c.q).join("; ") || "none"}.`, tags: ["credibility"] })}>Save assessment to evidence</Button>
      </div>
    </Card>
  );
}
void ExternalLink;
