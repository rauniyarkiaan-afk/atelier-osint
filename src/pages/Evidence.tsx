import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Archive, Bot, Download, FileDown, Fingerprint, List, Pencil, Plus, Rows3, ShieldCheck, Trash2, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ExtLink, Input, KV, Loading, PageHeader, Select, confirmDialog, cx, toast } from "../components/ui";
import { openSaveEvidence, KIND_OPTIONS, VERIFICATION_OPTIONS } from "../components/SaveEvidence";
import { seedAssistant } from "../components/InfoCard";
import { VerifBadge } from "./Workspaces";
import { db, sha256, type Evidence, type Verification } from "../lib/db";
import { download, toCSV, stamp } from "../lib/export";
import { fmtTime, hostOf } from "../lib/net";

export default function EvidencePage() {
  const all = useLiveQuery(() => db.evidence.orderBy("collectedAt").reverse().toArray(), []);
  const projects = useLiveQuery(() => db.projects.toArray(), []) ?? [];
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [verif, setVerif] = useState("all");
  const [project, setProject] = useState("all");
  const [view, setView] = useState<"list" | "timeline">("list");
  const [dateField, setDateField] = useState<"collectedAt" | "eventDate">("collectedAt");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Evidence | null>(null);

  const rows = useMemo(
    () =>
      (all ?? []).filter(
        (e) =>
          (kind === "all" || e.kind === kind) &&
          (verif === "all" || e.verification === verif) &&
          (project === "all" || (project === "none" ? !e.projectId : e.projectId === project)) &&
          (!q || (e.title + e.description + e.source + (e.url ?? "") + e.tags.join(" ")).toLowerCase().includes(q.toLowerCase())),
      ),
    [all, q, kind, verif, project],
  );
  const pname = (id?: string) => projects.find((p) => p.id === id)?.title ?? "—";
  const selectedRows = rows.filter((r) => sel.has(r.id));
  const target = selectedRows.length ? selectedRows : rows;

  const exportAs = (fmt: "json" | "csv" | "md") => {
    const plain = target.map(({ file, ...e }) => ({ ...e, project: pname(e.projectId), collected: new Date(e.collectedAt).toISOString(), hasFile: !!file }));
    if (fmt === "json") download(`evidence-${stamp()}.json`, JSON.stringify({ app: "atelier-osint", kind: "evidence", exportedAt: new Date().toISOString(), items: plain }, null, 2), "application/json");
    if (fmt === "csv") download(`evidence-${stamp()}.csv`, toCSV(plain.map((e) => ({ title: e.title, kind: e.kind, source: e.source, url: e.url, collected: e.collected, event_date: e.eventDate, verification: e.verification, project: e.project, tags: e.tags, sha256: e.sha256, file: e.fileName, description: e.description }))), "text/csv");
    if (fmt === "md")
      download(
        `evidence-${stamp()}.md`,
        `# Evidence log\n\nExported ${new Date().toISOString()} from ATELIER OSINT · ${plain.length} item(s)\n\n` +
          plain.map((e, i) => `## E${i + 1}. ${e.title}\n\n- **Type:** ${e.kind}\n- **Source:** ${e.source}${e.url ? ` — <${e.url}>` : ""}\n- **Collected:** ${e.collected}${e.eventDate ? `\n- **Event date:** ${e.eventDate}` : ""}\n- **Verification:** ${e.verification}\n- **Project:** ${e.project}${e.sha256 ? `\n- **SHA-256:** \`${e.sha256}\`` : ""}\n\n${e.description}\n`).join("\n"),
        "text/markdown",
      );
  };
  const bulk = async (patch: Partial<Evidence>) => {
    await db.evidence.bulkUpdate(selectedRows.map((r) => ({ key: r.id, changes: patch })));
    toast(`Updated ${selectedRows.length} item(s)`);
  };

  const groups = useMemo(() => {
    const m = new Map<string, Evidence[]>();
    for (const e of rows) {
      const d = dateField === "eventDate" ? e.eventDate?.slice(0, 10) ?? "No event date" : new Date(e.collectedAt).toISOString().slice(0, 10);
      m.set(d, [...(m.get(d) ?? []), e]);
    }
    return [...m.entries()].sort((a, b) => (a[0] === "No event date" ? 1 : b[0] === "No event date" ? -1 : b[0].localeCompare(a[0])));
  }, [rows, dateField]);

  return (
    <div>
      <PageHeader
        icon={<Archive className="size-5" />}
        title="Evidence Library"
        subtitle="Saved webpages, articles, documents, images, notes and references. Each item records its source, collection time and verification status; uploaded files are fingerprinted with SHA-256 and stay in this browser."
        actions={
          <>
            <Select defaultValue="" onChange={(e) => { if (e.target.value) exportAs(e.target.value as "json"); e.target.value = ""; }} aria-label="Export" className="w-auto">
              <option value="">Export {sel.size ? `${sel.size} selected` : `${rows.length} shown`}…</option>
              <option value="md">Markdown</option>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </Select>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openSaveEvidence({})}>Add evidence</Button>
          </>
        }
      />
      <div className="space-y-4 p-4 lg:p-6">
        <div className="flex flex-wrap gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, source, URL, tags" className="max-w-xs" aria-label="Search evidence" />
          <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type"><option value="all">All types</option>{KIND_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}</Select>
          <Select value={verif} onChange={(e) => setVerif(e.target.value)} aria-label="Verification"><option value="all">Any verification</option>{VERIFICATION_OPTIONS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</Select>
          <Select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project"><option value="all">All projects</option><option value="none">Not in a project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select>
          <div className="ml-auto flex rounded-md border border-line-2">
            <button onClick={() => setView("list")} className={cx("flex items-center gap-1.5 px-3 text-xs", view === "list" ? "bg-raised text-text" : "text-muted")}><List className="size-3.5" /> List</button>
            <button onClick={() => setView("timeline")} className={cx("flex items-center gap-1.5 px-3 text-xs", view === "timeline" ? "bg-raised text-text" : "text-muted")}><Rows3 className="size-3.5" /> Timeline</button>
          </div>
        </div>

        {sel.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-cyan-500/30 bg-cyan-500/5 px-3 py-2 text-xs">
            <span className="text-cyan-200">{sel.size} selected</span>
            <Select defaultValue="" onChange={(e) => { if (e.target.value) bulk({ verification: e.target.value as Verification }); e.target.value = ""; }} className="h-8 text-xs" aria-label="Set verification">
              <option value="">Set verification…</option>
              {VERIFICATION_OPTIONS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </Select>
            <Select defaultValue="" onChange={(e) => { if (e.target.value) bulk({ projectId: e.target.value === "none" ? undefined : e.target.value }); e.target.value = ""; }} className="h-8 text-xs" aria-label="Move to project">
              <option value="">Link to project…</option>
              <option value="none">Unlink from projects</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </Select>
            <Button size="sm" icon={<Bot className="size-3.5" />} onClick={() => seedAssistant("Review these evidence items: summarize what they establish, assess their verification status, and identify contradictions or gaps.", undefined, [`evidence:${[...sel].join(",")}`])}>Ask AI</Button>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={async () => { if (await confirmDialog(`Permanently delete ${sel.size} evidence item(s), including any attached files?`)) { await db.evidence.bulkDelete([...sel]); setSel(new Set()); toast("Deleted"); } }}>Delete</Button>
            <button onClick={() => setSel(new Set())} className="ml-auto text-muted hover:text-text">Clear selection</button>
          </div>
        )}

        {!all && <Loading />}
        {all && all.length === 0 && (
          <Card><Empty icon={<Archive className="size-10" />} title="The evidence library is empty" action={<Button variant="primary" onClick={() => openSaveEvidence({})}>Add evidence</Button>}>Use "Save evidence" on any map card, news article or tool result, or add documents and images here.</Empty></Card>
        )}

        <div className={cx("grid gap-4", open && "xl:grid-cols-[minmax(0,1fr)_420px]")}>
          {view === "list" ? (
            rows.length > 0 && (
              <Card className="min-w-0 overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="border-b border-line text-[11px] uppercase tracking-wide text-dim">
                    <tr>
                      <th className="w-8 px-3 py-2"><input type="checkbox" className="accent-cyan-500" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} aria-label="Select all" /></th>
                      <th className="px-2 py-2 text-left font-medium">Evidence</th>
                      <th className="px-2 py-2 text-left font-medium">Source</th>
                      <th className="px-2 py-2 text-left font-medium">Collected</th>
                      <th className="px-2 py-2 text-left font-medium">Project</th>
                      <th className="px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((e) => (
                      <tr key={e.id} className={cx("cursor-pointer hover:bg-raised", open?.id === e.id && "bg-cyan-500/8")} onClick={() => setOpen(e)}>
                        <td className="px-3 py-2" onClick={(x) => x.stopPropagation()}><input type="checkbox" className="accent-cyan-500" checked={sel.has(e.id)} onChange={(x) => setSel((s) => { const n = new Set(s); if (x.target.checked) n.add(e.id); else n.delete(e.id); return n; })} aria-label="Select" /></td>
                        <td className="max-w-[340px] px-2 py-2"><div className="truncate text-text">{e.title}</div><div className="text-[11px] text-dim">{e.kind}{e.fileName ? " · file" : ""}{e.tags.length ? ` · ${e.tags.join(", ")}` : ""}</div></td>
                        <td className="max-w-[180px] truncate px-2 text-muted">{e.source || hostOf(e.url)}</td>
                        <td className="whitespace-nowrap px-2 font-mono text-[11px] text-muted">{fmtTime(e.collectedAt).slice(0, 16)}</td>
                        <td className="max-w-[160px] truncate px-2 text-muted">{pname(e.projectId)}</td>
                        <td className="px-3"><VerifBadge v={e.verification} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
          ) : (
            <Card className="min-w-0">
              <CardHeader title="Evidence timeline" actions={<Select value={dateField} onChange={(e) => setDateField(e.target.value as typeof dateField)} className="h-8 text-xs" aria-label="Date field"><option value="collectedAt">By date collected</option><option value="eventDate">By event date</option></Select>} />
              <div className="px-4 py-4">
                {groups.map(([d, items]) => (
                  <div key={d} className="relative ml-2 border-l border-line-2 pb-4 pl-5 last:pb-0">
                    <span className="absolute -left-[5px] top-1 size-2.5 rounded-full bg-cyan-400" />
                    <div className="font-mono text-xs text-cyan-300">{d}</div>
                    <ul className="mt-1 space-y-1">
                      {items.map((e) => (
                        <li key={e.id}><button onClick={() => setOpen(e)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] hover:bg-raised"><span className="flex-1 truncate text-text">{e.title}</span><span className="text-[11px] text-dim">{e.source}</span><VerifBadge v={e.verification} /></button></li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {open && <Detail e={(all ?? []).find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)} projectName={pname(open.projectId)} />}
        </div>
      </div>
    </div>
  );
}

function Detail({ e, onClose, projectName }: { e: Evidence; onClose: () => void; projectName: string }) {
  const [url, setUrl] = useState<string>();
  const [exif, setExif] = useState<Record<string, unknown> | null>(null);
  const [hashCheck, setHashCheck] = useState<"" | "ok" | "mismatch" | "checking">("");
  useEffect(() => {
    if (!e.file) return;
    const u = URL.createObjectURL(e.file);
    setUrl(u);
    setExif(null);
    setHashCheck("");
    if (e.mime?.startsWith("image/"))
      import("exifr").then((m) => m.default.parse(e.file!, { tiff: true, exif: true, gps: true }).then((x) => setExif(x ?? {})).catch(() => setExif({})));
    return () => URL.revokeObjectURL(u);
  }, [e.id, e.file, e.mime]);
  const verify = async () => {
    if (!e.file || !e.sha256) return;
    setHashCheck("checking");
    setHashCheck((await sha256(e.file)) === e.sha256 ? "ok" : "mismatch");
  };
  return (
    <Card className="sticky top-4 h-fit">
      <div className="flex items-start gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wide text-cyan-400/80">{e.kind}</div>
          <h3 className="font-semibold text-text">{e.title}</h3>
        </div>
        <button onClick={onClose} className="rounded p-1 text-muted hover:bg-raised" aria-label="Close"><X className="size-4" /></button>
      </div>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
        {url && e.mime?.startsWith("image/") && <img src={url} alt={e.title} className="max-h-64 w-full rounded border border-line object-contain" />}
        {e.description && <p className="whitespace-pre-wrap text-text/90">{e.description}</p>}
        <KV
          rows={[
            ["Source", e.source],
            ["URL", e.url ? <ExtLink href={e.url}>{e.url.length > 60 ? e.url.slice(0, 60) + "…" : e.url}</ExtLink> : "—"],
            ["Collected", fmtTime(e.collectedAt)],
            ["Event date", e.eventDate ?? "—"],
            ["Verification", <VerifBadge v={e.verification} />],
            ["Project", projectName],
            ["Tags", e.tags.join(", ") || "—"],
            ...(e.lat !== undefined ? ([["Location", `${e.lat?.toFixed(4)}, ${e.lon?.toFixed(4)}`]] as [string, string][]) : []),
            ...(e.fileName ? ([["File", `${e.fileName} (${((e.size ?? 0) / 1024).toFixed(0)} KB, ${e.mime})`]] as [string, string][]) : []),
          ]}
        />
        {e.sha256 && (
          <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-dim"><Fingerprint className="size-3.5" /> SHA-256 fingerprint</div>
            <div className="mt-1 break-all font-mono text-[11px] text-muted">{e.sha256}</div>
            <div className="mt-1.5 flex items-center gap-2">
              <Button size="sm" icon={<ShieldCheck className="size-3.5" />} onClick={verify} loading={hashCheck === "checking"}>Verify integrity</Button>
              {hashCheck === "ok" && <Badge tone="ok">File unchanged since collection</Badge>}
              {hashCheck === "mismatch" && <Badge tone="bad">Hash mismatch!</Badge>}
            </div>
          </div>
        )}
        {exif && (
          <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
            <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Embedded image metadata (EXIF)</div>
            {Object.keys(exif).length === 0 ? <div className="mt-1 text-xs text-muted">No EXIF metadata (often stripped by social platforms).</div> : (
              <KV rows={Object.entries(exif).filter(([, v]) => typeof v !== "object" || v instanceof Date).slice(0, 18).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : String(v)])} />
            )}
            <div className="mt-1 text-[10px] text-dim">Metadata can be edited or forged; treat it as a lead, not proof.</div>
          </div>
        )}
        {e.url && (
          <div className="flex flex-wrap gap-2 text-xs">
            <ExtLink href={`https://web.archive.org/web/*/${e.url}`}>Archived copies (Wayback)</ExtLink>
            <ExtLink href={`https://web.archive.org/save/${e.url}`}>Archive now</ExtLink>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2.5">
        <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => openSaveEvidence(e)}>Edit</Button>
        {url && <Button size="sm" icon={<FileDown className="size-3.5" />} onClick={() => download(e.fileName ?? "evidence", e.file!)}>File</Button>}
        <Button size="sm" icon={<Download className="size-3.5" />} onClick={() => { const { file, ...rest } = e; download(`evidence-${e.id.slice(0, 8)}.json`, JSON.stringify({ ...rest, hasFile: !!file }, null, 2), "application/json"); }}>JSON</Button>
        <Button size="sm" icon={<Bot className="size-3.5" />} onClick={() => seedAssistant(`Assess this evidence item: what does it show, how reliable is it, and how could it be verified?`, undefined, [`evidence:${e.id}`])}>Ask AI</Button>
        <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={async () => { if (await confirmDialog("Delete this evidence item permanently?")) { await db.evidence.delete(e.id); onClose(); } }}>Delete</Button>
      </div>
    </Card>
  );
}
