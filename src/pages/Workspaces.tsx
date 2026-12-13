import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowLeft, Archive, Bot, CalendarClock, Download, FileText, FolderKanban, FolderPlus, Link2, Lightbulb, NotebookPen, Pencil, Pin, PinOff, Plus, Share2, Target, Trash2, Upload,
} from "lucide-react";
import { Badge, Button, Card, CardHeader, Empty, ExtLink, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, confirmDialog, cx, toast } from "../components/ui";
import { SourceRefInput, emptyRef, refIsValid } from "../components/SourceRefInput";
import { openSaveEvidence } from "../components/SaveEvidence";
import { seedAssistant } from "../components/InfoCard";
import { useHashRoute, navigate } from "../lib/hooks";
import { db, uid, deleteProject, loadProjectBundle, refLabel, type Confidence, type Finding, type Note, type Project, type Reliability, type SourceLink, type SourceRef, type TimelineEntry } from "../lib/db";
import { download, slug, stamp } from "../lib/export";
import { fmtTime, hostOf } from "../lib/net";

export default function Workspaces() {
  const [path] = useHashRoute();
  const id = path.split("/")[1];
  return id ? <ProjectView id={id} /> : <ProjectList />;
}

// ---------------------------------------------------------------- list
function ProjectList() {
  const projects = useLiveQuery(() => db.projects.toArray(), []);
  const counts = useLiveQuery(async () => {
    const [e, n, f] = await Promise.all([db.evidence.toArray(), db.notes.toArray(), db.findings.toArray()]);
    const c: Record<string, { e: number; n: number; f: number }> = {};
    const bump = (pid: string | undefined, k: "e" | "n" | "f") => pid && ((c[pid] ??= { e: 0, n: 0, f: 0 })[k] += 1);
    e.forEach((x) => bump(x.projectId, "e"));
    n.forEach((x) => bump(x.projectId, "n"));
    f.forEach((x) => bump(x.projectId, "f"));
    return c;
  }, []);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState("updated");
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const tags = useMemo(() => [...new Set((projects ?? []).flatMap((p) => p.tags))].sort(), [projects]);
  const rows = useMemo(() => {
    const r = (projects ?? []).filter((p) => (status === "all" || p.status === status) && (!tag || p.tags.includes(tag)) && (!q || (p.title + p.description + p.tags.join(" ")).toLowerCase().includes(q.toLowerCase())));
    r.sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (sort === "title" ? a.title.localeCompare(b.title) : sort === "created" ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
    return r;
  }, [projects, q, status, tag, sort]);

  const importProject = async (file: File) => {
    try {
      const j = JSON.parse(await file.text());
      if (j.app !== "atelier-osint" || j.kind !== "project" || !j.bundle?.project) throw new Error("Not an ATELIER OSINT project export.");
      const b = j.bundle;
      const newId = uid();
      const remap = (pid?: string) => (pid ? newId : undefined);
      await db.transaction("rw", [db.projects, db.notes, db.sources, db.evidence, db.findings, db.timeline, db.nodes, db.edges], async () => {
        await db.projects.add({ ...b.project, id: newId, title: `${b.project.title} (imported)`, updatedAt: Date.now() });
        await db.notes.bulkAdd(b.notes.map((x: Note) => ({ ...x, id: uid(), projectId: newId })));
        await db.sources.bulkAdd(b.sources.map((x: SourceLink) => ({ ...x, id: uid(), projectId: newId })));
        const evMap: Record<string, string> = {};
        await db.evidence.bulkAdd(b.evidence.map((x: { id: string; hasFile?: boolean }) => { const nid = uid(); evMap[x.id] = nid; const { hasFile, ...rest } = x; void hasFile; return { ...rest, id: nid, projectId: newId }; }) as never[]);
        await db.findings.bulkAdd(b.findings.map((x: Finding) => ({ ...x, id: uid(), projectId: newId, basis: x.basis.map((r) => (r.evidenceId ? { ...r, evidenceId: evMap[r.evidenceId] } : r)) })));
        await db.timeline.bulkAdd(b.timeline.map((x: TimelineEntry) => ({ ...x, id: uid(), projectId: newId })));
        const nodeMap: Record<string, string> = {};
        await db.nodes.bulkAdd(b.nodes.map((x: { id: string }) => { const nid = uid(); nodeMap[x.id] = nid; return { ...x, id: nid, projectId: remap(newId) }; }) as never[]);
        await db.edges.bulkAdd(b.edges.map((x: { from: string; to: string }) => ({ ...x, id: uid(), projectId: newId, from: nodeMap[x.from], to: nodeMap[x.to] })) as never[]);
      });
      toast("Project imported (attached files are not included in exports)");
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  return (
    <div>
      <PageHeader
        icon={<FolderKanban className="size-5" />}
        title="Investigation Workspaces"
        subtitle="Research projects with objectives, notes, sources, evidence, findings and timelines. Everything is stored privately in this browser (IndexedDB); export to keep a copy or move it to another device."
        actions={
          <>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line-2 px-3.5 text-sm hover:bg-raised">
              <Upload className="size-4" /> Import
              <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importProject(e.target.files[0])} />
            </label>
            <Button variant="primary" icon={<FolderPlus className="size-4" />} onClick={() => setEditing({})}>
              New project
            </Button>
          </>
        }
      />
      <div className="space-y-4 p-4 lg:p-6">
        <div className="flex flex-wrap gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" className="max-w-xs" aria-label="Search projects" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="closed">Closed</option>
          </Select>
          <Select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="updated">Recently updated</option>
            <option value="created">Recently created</option>
            <option value="title">Title</option>
          </Select>
        </div>
        {projects && projects.length === 0 && (
          <Card>
            <Empty icon={<FolderKanban className="size-10" />} title="No investigations yet" action={<Button variant="primary" icon={<FolderPlus className="size-4" />} onClick={() => setEditing({})}>Create your first project</Button>}>
              A project collects everything about one research question: objectives, sources, evidence, findings, a timeline and a relationship graph, ready to export as a report.
            </Empty>
          </Card>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => (
            <a key={p.id} href={`#/workspaces/${p.id}`} className="group rounded-lg border border-line bg-panel p-4 hover:border-cyan-500/40">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {p.pinned && <Pin className="size-3.5 text-cyan-400" />}
                    <h3 className="truncate font-semibold text-text group-hover:text-cyan-200">{p.title}</h3>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[13px] text-muted">{p.description || "No description."}</p>
                </div>
                <Badge tone={p.status === "active" ? "ok" : p.status === "paused" ? "warn" : "muted"}>{p.status}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.tags.slice(0, 5).map((t) => (
                  <Badge key={t} tone="info">{t}</Badge>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-3 text-[11px] text-dim">
                <span>{counts?.[p.id]?.e ?? 0} evidence</span>
                <span>{counts?.[p.id]?.n ?? 0} notes</span>
                <span>{counts?.[p.id]?.f ?? 0} findings</span>
                <span className="ml-auto">Updated {fmtTime(p.updatedAt).slice(0, 10)}</span>
              </div>
            </a>
          ))}
        </div>
      </div>
      {editing && <ProjectForm initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ProjectForm({ initial, onClose }: { initial: Partial<Project>; onClose: () => void }) {
  const [p, setP] = useState<Partial<Project>>({ status: "active", objectives: [""], tags: [], ...initial });
  const save = async () => {
    if (!p.title?.trim()) return toast("A project needs a title", "bad");
    const now = Date.now();
    const row: Project = { id: p.id ?? uid(), title: p.title.trim(), description: p.description ?? "", objectives: (p.objectives ?? []).map((o) => o.trim()).filter(Boolean), tags: p.tags ?? [], status: p.status ?? "active", pinned: p.pinned, createdAt: p.createdAt ?? now, updatedAt: now };
    await db.projects.put(row);
    localStorage.setItem("atelier-osint:last-project", row.id);
    toast(initial.id ? "Project updated" : "Project created");
    onClose();
    if (!initial.id) navigate(`workspaces/${row.id}`);
  };
  return (
    <Modal open onClose={onClose} title={initial.id ? "Edit project" : "New research project"} wide footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{initial.id ? "Save" : "Create project"}</Button></>}>
      <div className="space-y-3">
        <Field label="Project title"><Input value={p.title ?? ""} onChange={(e) => setP({ ...p, title: e.target.value })} autoFocus placeholder="e.g. Red Sea shipping disruption, Q4" /></Field>
        <Field label="Description"><Textarea rows={3} value={p.description ?? ""} onChange={(e) => setP({ ...p, description: e.target.value })} placeholder="What question is this investigation answering?" /></Field>
        <Field label="Research objectives" hint="One per line. These guide the AI assistant and appear in reports.">
          <Textarea rows={4} value={(p.objectives ?? []).join("\n")} onChange={(e) => setP({ ...p, objectives: e.target.value.split("\n") })} placeholder={"Establish a timeline of reported incidents\nIdentify affected ports and routes\nCompare official and media accounts"} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tags (comma separated)"><Input value={(p.tags ?? []).join(", ")} onChange={(e) => setP({ ...p, tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} /></Field>
          <Field label="Status">
            <Select value={p.status} onChange={(e) => setP({ ...p, status: e.target.value as Project["status"] })} className="w-full">
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="closed">Closed</option>
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- detail
type Tab = "overview" | "notes" | "sources" | "evidence" | "findings" | "timeline";

function ProjectView({ id }: { id: string }) {
  const project = useLiveQuery(() => db.projects.get(id).then((p) => p ?? null), [id]);
  const notes = useLiveQuery(() => db.notes.where({ projectId: id }).reverse().sortBy("updatedAt"), [id]) ?? [];
  const sources = useLiveQuery(() => db.sources.where({ projectId: id }).toArray(), [id]) ?? [];
  const evidence = useLiveQuery(() => db.evidence.where({ projectId: id }).reverse().sortBy("collectedAt"), [id]) ?? [];
  const findings = useLiveQuery(() => db.findings.where({ projectId: id }).toArray(), [id]) ?? [];
  const timeline = useLiveQuery(() => db.timeline.where({ projectId: id }).sortBy("date"), [id]) ?? [];
  const nodes = useLiveQuery(() => db.nodes.where({ projectId: id }).count(), [id]) ?? 0;
  const reports = useLiveQuery(() => db.reports.where({ projectId: id }).toArray(), [id]) ?? [];
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (project) localStorage.setItem("atelier-osint:last-project", id);
  }, [project, id]);

  if (project === undefined) return <div className="p-8 text-sm text-muted">Loading…</div>;
  if (project === null) return <div className="p-6"><a href="#/workspaces" className="text-sm text-cyan-300">← All projects</a><Empty title="Project not found">It may have been deleted.</Empty></div>;
  const touch = () => db.projects.update(id, { updatedAt: Date.now() });

  const exportJSON = async () => {
    const bundle = await loadProjectBundle(id);
    download(`${slug(project.title)}-${stamp()}.json`, JSON.stringify({ app: "atelier-osint", kind: "project", exportedAt: new Date().toISOString(), bundle }, null, 2), "application/json");
  };
  const remove = async () => {
    if (!(await confirmDialog(`Delete "${project.title}"? Notes, sources, findings, timeline and graph items in this project are deleted. Evidence stays in the library, unlinked.`))) return;
    await deleteProject(id);
    toast("Project deleted");
    navigate("workspaces");
  };

  return (
    <div>
      <div className="border-b border-line bg-panel/60 px-5 py-4 lg:px-6">
        <a href="#/workspaces" className="inline-flex items-center gap-1 text-xs text-muted hover:text-cyan-300"><ArrowLeft className="size-3" /> All projects</a>
        <div className="mt-2 flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">{project.title}</h1>
              <Badge tone={project.status === "active" ? "ok" : project.status === "paused" ? "warn" : "muted"}>{project.status}</Badge>
            </div>
            <p className="mt-1 max-w-3xl text-[13px] text-muted">{project.description}</p>
            <div className="mt-1 text-[11px] text-dim">Created {fmtTime(project.createdAt)} · updated {fmtTime(project.updatedAt)}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<Bot className="size-3.5" />} onClick={() => seedAssistant("Summarize the information collected in this research workspace. Separate verified facts, reported claims and unverified items, list gaps against the objectives, and suggest next research steps.", undefined, [`project:${id}`])}>Ask AI</Button>
            <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => navigate(`reports?project=${id}`)}>Generate report</Button>
            <Button size="sm" icon={<Share2 className="size-3.5" />} onClick={() => navigate(`graph?project=${id}`)}>Graph ({nodes})</Button>
            <Button size="sm" icon={<Download className="size-3.5" />} onClick={exportJSON}>Export</Button>
            <Button size="sm" icon={project.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />} onClick={() => db.projects.update(id, { pinned: !project.pinned })}>{project.pinned ? "Unpin" : "Pin"}</Button>
            <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>Edit</Button>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={remove}>Delete</Button>
          </div>
        </div>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "notes", label: "Notes", count: notes.length },
          { id: "sources", label: "Sources", count: sources.length },
          { id: "evidence", label: "Evidence", count: evidence.length },
          { id: "findings", label: "Findings", count: findings.length },
          { id: "timeline", label: "Timeline", count: timeline.length },
        ]}
      />
      <div className="p-4 lg:p-6">
        {tab === "overview" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader icon={<Target className="size-4" />} title="Research objectives" actions={<Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>} />
              {project.objectives.length ? (
                <ol className="list-decimal space-y-1.5 py-3 pl-9 pr-4 text-[13px] text-text">
                  {project.objectives.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ol>
              ) : <Empty title="No objectives yet" />}
            </Card>
            <Card>
              <CardHeader title="At a glance" />
              <div className="grid grid-cols-2 gap-2 px-4 py-3 text-center">
                {[["Notes", notes.length], ["Sources", sources.length], ["Evidence", evidence.length], ["Findings", findings.length], ["Timeline", timeline.length], ["Reports", reports.length]].map(([l, v]) => (
                  <div key={l} className="rounded-md border border-line bg-panel-2 py-2"><div className="font-mono text-lg text-cyan-300">{v}</div><div className="text-[10px] uppercase tracking-wide text-dim">{l}</div></div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 px-4 pb-4">{project.tags.map((t) => <Badge key={t} tone="info">{t}</Badge>)}</div>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader icon={<Lightbulb className="size-4" />} title="Latest findings" actions={<Button size="sm" variant="ghost" onClick={() => setTab("findings")}>All →</Button>} />
              {findings.length ? (
                <ul className="divide-y divide-line">
                  {findings.slice(-5).reverse().map((f) => (
                    <li key={f.id} className="px-4 py-2.5 text-[13px]"><ConfBadge c={f.confidence} /> <span className="ml-1 text-text">{f.statement}</span></li>
                  ))}
                </ul>
              ) : <Empty title="No findings recorded" />}
            </Card>
            <Card>
              <CardHeader icon={<FileText className="size-4" />} title="Reports" />
              {reports.length ? (
                <ul className="divide-y divide-line">
                  {reports.map((r) => (
                    <li key={r.id} className="px-4 py-2 text-[13px]"><a href={`#/reports?open=${r.id}`} className="text-text hover:text-cyan-200">{r.title}</a><div className="text-[11px] text-dim">{r.type} · {fmtTime(r.createdAt)}</div></li>
                  ))}
                </ul>
              ) : <Empty title="No reports yet" action={<Button size="sm" onClick={() => navigate(`reports?project=${id}`)}>Generate</Button>} />}
            </Card>
          </div>
        )}
        {tab === "notes" && <NotesTab projectId={id} notes={notes} touch={touch} />}
        {tab === "sources" && <SourcesTab projectId={id} sources={sources} touch={touch} />}
        {tab === "evidence" && <EvidenceTab projectId={id} evidence={evidence} />}
        {tab === "findings" && <FindingsTab projectId={id} findings={findings} touch={touch} />}
        {tab === "timeline" && <TimelineTab projectId={id} entries={timeline} touch={touch} />}
      </div>
      {editing && <ProjectForm initial={project} onClose={() => setEditing(false)} />}
    </div>
  );
}

function ConfBadge({ c }: { c: Confidence }) {
  return <Badge tone={c === "high" ? "ok" : c === "moderate" ? "warn" : "bad"}>{c} confidence</Badge>;
}
function RefView({ r }: { r: SourceRef }) {
  return (
    <span className={cx("text-[11px]", r.kind === "analyst" ? "text-amber-200/80" : "text-dim")}>
      {r.kind === "analyst" ? "Analyst observation: " : r.kind === "evidence" ? "Evidence: " : "Source: "}
      {r.url ? <ExtLink href={r.url}>{r.label || hostOf(r.url)}</ExtLink> : r.label}
    </span>
  );
}

// ---------- notes
function NotesTab({ projectId, notes, touch }: { projectId: string; notes: Note[]; touch: () => void }) {
  const [edit, setEdit] = useState<Partial<Note> | null>(null);
  const [q, setQ] = useState("");
  const save = async () => {
    if (!edit?.title?.trim() || !edit.body?.trim()) return toast("Title and text are required", "bad");
    if (!edit.source || !refIsValid(edit.source)) return toast("Add a source reference (or mark it as an analyst observation)", "bad");
    const now = Date.now();
    await db.notes.put({ id: edit.id ?? uid(), projectId, title: edit.title.trim(), body: edit.body, source: edit.source, aiGenerated: edit.aiGenerated, createdAt: edit.createdAt ?? now, updatedAt: now });
    touch();
    setEdit(null);
  };
  const rows = notes.filter((n) => !q || (n.title + n.body).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className="max-w-xs" aria-label="Search notes" />
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ source: emptyRef() })}>New note</Button>
      </div>
      {rows.length === 0 && <Card><Empty icon={<NotebookPen className="size-8" />} title="No notes">Research notes keep your working observations, each tied to a source.</Empty></Card>}
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((n) => (
          <Card key={n.id} className="flex flex-col">
            <div className="flex items-start gap-2 px-4 pt-3">
              <h3 className="flex-1 font-medium text-text">{n.title}</h3>
              {n.aiGenerated && <Badge tone="info" title="Generated by the AI assistant">AI-generated</Badge>}
            </div>
            <p className="flex-1 whitespace-pre-wrap px-4 py-2 text-[13px] text-text/90">{n.body}</p>
            <div className="flex items-center gap-2 border-t border-line px-4 py-2">
              <RefView r={n.source} />
              <span className="ml-auto text-[10px] text-dim">{fmtTime(n.updatedAt)}</span>
              <button className="text-muted hover:text-text" onClick={() => setEdit(n)} aria-label="Edit note"><Pencil className="size-3.5" /></button>
              <button className="text-muted hover:text-rose-300" onClick={async () => (await confirmDialog("Delete this note?")) && db.notes.delete(n.id)} aria-label="Delete note"><Trash2 className="size-3.5" /></button>
            </div>
          </Card>
        ))}
      </div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? "Edit note" : "New note"} wide footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save note</Button></>}>
          <div className="space-y-3">
            <Field label="Title"><Input value={edit.title ?? ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} autoFocus /></Field>
            <Field label="Note"><Textarea rows={8} value={edit.body ?? ""} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
            <SourceRefInput value={edit.source ?? emptyRef()} onChange={(r) => setEdit({ ...edit, source: r })} projectId={projectId} />
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- sources
const RELIABILITY: { id: Reliability; label: string }[] = [
  { id: "official", label: "Official (government / intergovernmental)" },
  { id: "authoritative-dataset", label: "Authoritative dataset" },
  { id: "established-media", label: "Established media" },
  { id: "other-media", label: "Other media / blog" },
  { id: "community", label: "Community / crowdsourced" },
  { id: "unknown", label: "Unknown / unassessed" },
];
function SourcesTab({ projectId, sources, touch }: { projectId: string; sources: SourceLink[]; touch: () => void }) {
  const [edit, setEdit] = useState<Partial<SourceLink> | null>(null);
  const save = async () => {
    if (!edit?.url?.trim() || !/^https?:\/\//.test(edit.url)) return toast("Enter a full URL (https://…)", "bad");
    await db.sources.put({ id: edit.id ?? uid(), projectId, title: edit.title?.trim() || hostOf(edit.url), url: edit.url.trim(), publisher: edit.publisher?.trim() || hostOf(edit.url), reliability: edit.reliability ?? "unknown", notes: edit.notes ?? "", accessedAt: edit.accessedAt ?? Date.now() });
    touch();
    setEdit(null);
  };
  return (
    <div className="space-y-3">
      <Button variant="primary" icon={<Link2 className="size-4" />} onClick={() => setEdit({ reliability: "unknown" })}>Add source link</Button>
      <Card>
        {sources.length === 0 ? <Empty icon={<Link2 className="size-8" />} title="No public source links yet">Keep every web source you consult, with a reliability assessment, so reports can cite it.</Empty> : (
          <ul className="divide-y divide-line">
            {sources.map((s) => (
              <li key={s.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <ExtLink href={s.url} className="text-[13px]">{s.title}</ExtLink>
                  <div className="mt-0.5 text-[11px] text-dim">{s.publisher} · accessed {fmtTime(s.accessedAt)}</div>
                  {s.notes && <p className="mt-1 text-[12px] text-muted">{s.notes}</p>}
                </div>
                <Badge tone={s.reliability === "official" || s.reliability === "authoritative-dataset" ? "ok" : s.reliability === "established-media" ? "info" : s.reliability === "unknown" ? "muted" : "warn"}>{RELIABILITY.find((r) => r.id === s.reliability)?.label.split(" (")[0]}</Badge>
                <button className="text-muted hover:text-text" onClick={() => setEdit(s)} aria-label="Edit source"><Pencil className="size-3.5" /></button>
                <button className="text-muted hover:text-rose-300" onClick={async () => (await confirmDialog("Remove this source link?")) && db.sources.delete(s.id)} aria-label="Delete source"><Trash2 className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title="Public source link" footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
          <div className="space-y-3">
            <Field label="URL"><Input value={edit.url ?? ""} onChange={(e) => setEdit({ ...edit, url: e.target.value })} autoFocus placeholder="https://…" /></Field>
            <Field label="Title"><Input value={edit.title ?? ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Publisher"><Input value={edit.publisher ?? ""} onChange={(e) => setEdit({ ...edit, publisher: e.target.value })} /></Field>
            <Field label="Reliability assessment">
              <Select value={edit.reliability} onChange={(e) => setEdit({ ...edit, reliability: e.target.value as Reliability })} className="w-full">
                {RELIABILITY.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </Select>
            </Field>
            <Field label="Notes"><Textarea rows={3} value={edit.notes ?? ""} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- evidence (linked)
function EvidenceTab({ projectId, evidence }: { projectId: string; evidence: import("../lib/db").Evidence[] }) {
  const unlinked = useLiveQuery(() => db.evidence.filter((e) => !e.projectId).toArray(), []) ?? [];
  const [linkOpen, setLinkOpen] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Archive className="size-4" />} onClick={() => openSaveEvidence({ projectId })}>Add evidence</Button>
        <Button icon={<Link2 className="size-4" />} onClick={() => setLinkOpen(true)} disabled={!unlinked.length}>Link from library ({unlinked.length})</Button>
        <a href="#/evidence" className="ml-auto self-center text-xs text-cyan-300 hover:underline">Open evidence library →</a>
      </div>
      <Card>
        {evidence.length === 0 ? <Empty icon={<Archive className="size-8" />} title="No evidence linked">Save items from the map, news or tools, or upload documents and images.</Empty> : (
          <ul className="divide-y divide-line">
            {evidence.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-text">{e.title}</div>
                  <div className="mt-0.5 text-[11px] text-dim">{e.kind} · {e.source} · collected {fmtTime(e.collectedAt)}{e.eventDate ? ` · event ${e.eventDate}` : ""}{e.fileName ? ` · file: ${e.fileName}` : ""}</div>
                  {e.url && <ExtLink href={e.url} className="text-[11px]">{e.url.slice(0, 90)}</ExtLink>}
                </div>
                <VerifBadge v={e.verification} />
                <button className="text-muted hover:text-text" onClick={() => openSaveEvidence(e)} aria-label="Edit evidence"><Pencil className="size-3.5" /></button>
                <button className="text-muted hover:text-amber-300" title="Unlink from project (keeps it in the library)" onClick={() => db.evidence.update(e.id, { projectId: undefined })} aria-label="Unlink"><Link2 className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {linkOpen && (
        <Modal open onClose={() => setLinkOpen(false)} title="Link evidence from the library" wide>
          <ul className="divide-y divide-line">
            {unlinked.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 text-[13px]"><div className="truncate text-text">{e.title}</div><div className="text-[11px] text-dim">{e.source}</div></div>
                <Button size="sm" onClick={() => db.evidence.update(e.id, { projectId })}>Link</Button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}
export function VerifBadge({ v }: { v: import("../lib/db").Verification }) {
  const t = { verified: "ok", "partially-verified": "info", unverified: "muted", disputed: "warn", false: "bad" } as const;
  return <Badge tone={t[v]}>{v.replace("-", " ")}</Badge>;
}

// ---------- findings
function FindingsTab({ projectId, findings, touch }: { projectId: string; findings: Finding[]; touch: () => void }) {
  const [edit, setEdit] = useState<Partial<Finding> | null>(null);
  const save = async () => {
    if (!edit?.statement?.trim()) return toast("Write the finding", "bad");
    const basis = (edit.basis ?? []).filter(refIsValid);
    if (!basis.length) return toast("A finding needs at least one source reference", "bad");
    await db.findings.put({ id: edit.id ?? uid(), projectId, statement: edit.statement.trim(), confidence: edit.confidence ?? "moderate", basis, createdAt: edit.createdAt ?? Date.now() });
    touch();
    setEdit(null);
  };
  return (
    <div className="space-y-3">
      <Button variant="primary" icon={<Lightbulb className="size-4" />} onClick={() => setEdit({ confidence: "moderate", basis: [emptyRef()] })}>Record finding</Button>
      <Card>
        {findings.length === 0 ? <Empty icon={<Lightbulb className="size-8" />} title="No findings yet">Findings are conclusions you are prepared to stand behind, each with a confidence level and the sources it rests on.</Empty> : (
          <ul className="divide-y divide-line">
            {findings.map((f) => (
              <li key={f.id} className="px-4 py-3">
                <div className="flex items-start gap-2">
                  <ConfBadge c={f.confidence} />
                  <p className="flex-1 text-[13px] text-text">{f.statement}</p>
                  <button className="text-muted hover:text-text" onClick={() => setEdit(f)} aria-label="Edit finding"><Pencil className="size-3.5" /></button>
                  <button className="text-muted hover:text-rose-300" onClick={async () => (await confirmDialog("Delete this finding?")) && db.findings.delete(f.id)} aria-label="Delete finding"><Trash2 className="size-3.5" /></button>
                </div>
                <div className="mt-1.5 flex flex-col gap-0.5 pl-1">{f.basis.map((b, i) => <RefView key={i} r={b} />)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title="Finding" wide footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save finding</Button></>}>
          <div className="space-y-3">
            <Field label="Finding statement"><Textarea rows={3} value={edit.statement ?? ""} onChange={(e) => setEdit({ ...edit, statement: e.target.value })} autoFocus /></Field>
            <Field label="Confidence" hint="High: multiple independent reliable sources. Moderate: credible but limited sourcing. Low: plausible, thinly sourced.">
              <Select value={edit.confidence} onChange={(e) => setEdit({ ...edit, confidence: e.target.value as Confidence })} className="w-full">
                <option value="high">High</option>
                <option value="moderate">Moderate</option>
                <option value="low">Low</option>
              </Select>
            </Field>
            {(edit.basis ?? []).map((b, i) => (
              <div key={i} className="relative">
                <SourceRefInput label={`Basis ${i + 1}`} value={b} onChange={(r) => setEdit({ ...edit, basis: edit.basis!.map((x, k) => (k === i ? r : x)) })} projectId={projectId} />
                {i > 0 && <button className="absolute right-2 top-0 text-xs text-muted hover:text-rose-300" onClick={() => setEdit({ ...edit, basis: edit.basis!.filter((_, k) => k !== i) })}>remove</button>}
              </div>
            ))}
            <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ ...edit, basis: [...(edit.basis ?? []), emptyRef()] })}>Add another source</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- timeline
function TimelineTab({ projectId, entries, touch }: { projectId: string; entries: TimelineEntry[]; touch: () => void }) {
  const [edit, setEdit] = useState<Partial<TimelineEntry> | null>(null);
  const evidenceDates = useLiveQuery(() => db.evidence.where({ projectId }).filter((e) => !!e.eventDate).toArray(), [projectId]) ?? [];
  const save = async () => {
    if (!edit?.date || !edit.title?.trim()) return toast("Date and title are required", "bad");
    if (!edit.source || !refIsValid(edit.source)) return toast("Add a source reference", "bad");
    await db.timeline.put({ id: edit.id ?? uid(), projectId, date: edit.date, title: edit.title.trim(), description: edit.description ?? "", source: edit.source });
    touch();
    setEdit(null);
  };
  const importFromEvidence = async () => {
    const existing = new Set(entries.map((e) => e.source.evidenceId).filter(Boolean));
    const add = evidenceDates.filter((e) => !existing.has(e.id));
    await db.timeline.bulkAdd(add.map((e) => ({ id: uid(), projectId, date: e.eventDate!, title: e.title, description: e.description.slice(0, 300), source: { kind: "evidence" as const, label: e.title, evidenceId: e.id, url: e.url } })));
    toast(`${add.length} event(s) added from evidence dates`);
    touch();
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<CalendarClock className="size-4" />} onClick={() => setEdit({ date: new Date().toISOString().slice(0, 10), source: emptyRef() })}>Add event</Button>
        <Button icon={<Archive className="size-4" />} onClick={importFromEvidence} disabled={!evidenceDates.length}>Add from evidence event dates ({evidenceDates.length})</Button>
      </div>
      <Card className="px-4 py-4">
        {entries.length === 0 ? <Empty icon={<CalendarClock className="size-8" />} title="Timeline is empty" /> : (
          <ol className="relative ml-2 border-l border-line-2">
            {entries.map((t) => (
              <li key={t.id} className="relative mb-4 pl-5 last:mb-0">
                <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full bg-cyan-400" />
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] text-cyan-300">{t.date}</div>
                    <div className="text-[13px] font-medium text-text">{t.title}</div>
                    {t.description && <p className="mt-0.5 text-[12px] text-muted">{t.description}</p>}
                    <RefView r={t.source} />
                  </div>
                  <button className="text-muted hover:text-text" onClick={() => setEdit(t)} aria-label="Edit event"><Pencil className="size-3.5" /></button>
                  <button className="text-muted hover:text-rose-300" onClick={async () => (await confirmDialog("Delete this timeline entry?")) && db.timeline.delete(t.id)} aria-label="Delete event"><Trash2 className="size-3.5" /></button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title="Timeline event" wide footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
              <Field label="Date (or date-time)"><Input type="text" value={edit.date ?? ""} onChange={(e) => setEdit({ ...edit, date: e.target.value })} placeholder="YYYY-MM-DD or YYYY-MM-DD HH:MM" /></Field>
              <Field label="Title"><Input value={edit.title ?? ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} autoFocus /></Field>
            </div>
            <Field label="Description"><Textarea rows={3} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <SourceRefInput value={edit.source ?? emptyRef()} onChange={(r) => setEdit({ ...edit, source: r })} projectId={projectId} />
          </div>
        </Modal>
      )}
    </div>
  );
}
export { refLabel };
