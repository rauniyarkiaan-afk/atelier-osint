import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import cytoscape, { type Core } from "cytoscape";
import { Download, GitBranchPlus, ImageDown, Maximize2, Pencil, Plus, Search, Share2, Trash2, Upload, X } from "lucide-react";
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Textarea, confirmDialog, toast } from "../components/ui";
import { SourceRefInput, emptyRef, refIsValid } from "../components/SourceRefInput";
import { db, uid, refLabel, type Confidence, type GraphEdge, type GraphNode, type NodeType } from "../lib/db";
import { download, stamp } from "../lib/export";
import { ExtLink } from "../components/ui";

const NODE_TYPES: { id: NodeType; label: string; color: string; shape: string }[] = [
  { id: "organization", label: "Organization", color: "#22d3ee", shape: "round-rectangle" },
  { id: "company", label: "Company", color: "#3b82f6", shape: "round-rectangle" },
  { id: "institution", label: "Public institution", color: "#a78bfa", shape: "round-rectangle" },
  { id: "country", label: "Country", color: "#34d399", shape: "hexagon" },
  { id: "location", label: "Location", color: "#2dd4bf", shape: "diamond" },
  { id: "event", label: "Public event", color: "#fb923c", shape: "star" },
  { id: "document", label: "Document", color: "#e2e8f0", shape: "rectangle" },
  { id: "news", label: "News report", color: "#fbbf24", shape: "rectangle" },
  { id: "infrastructure", label: "Infrastructure", color: "#f472b6", shape: "triangle" },
  { id: "other", label: "Other", color: "#94a3b8", shape: "ellipse" },
];
const RELATIONS = ["located in", "operates in", "reported by", "connected to", "owned by", "associated with", "part of", "supplies", "affected by", "regulated by", "member of", "mentions"];

export default function Graph({ params }: { params: URLSearchParams }) {
  const projects = useLiveQuery(() => db.projects.toArray(), []) ?? [];
  const [project, setProject] = useState(params.get("project") ?? "all");
  const nodes = useLiveQuery(() => (project === "all" ? db.nodes.toArray() : project === "none" ? db.nodes.filter((n) => !n.projectId).toArray() : db.nodes.where({ projectId: project }).toArray()), [project]) ?? [];
  const edges = useLiveQuery(() => db.edges.toArray(), []) ?? [];
  const nodeIds = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const shownEdges = useMemo(() => edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to)), [edges, nodeIds]);

  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const [layout, setLayout] = useState("cose");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<{ kind: "node" | "edge"; id: string } | null>(null);
  const [nodeForm, setNodeForm] = useState<Partial<GraphNode> | null>(null);
  const [edgeForm, setEdgeForm] = useState<Partial<GraphEdge> | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<Set<NodeType>>(new Set(NODE_TYPES.map((t) => t.id)));
  const connectRef = useRef<string | null>(null);
  connectRef.current = connectFrom;

  // create cytoscape once
  useEffect(() => {
    if (!box.current) return;
    const c = cytoscape({
      container: box.current,
      wheelSensitivity: 0.25,
      minZoom: 0.15,
      maxZoom: 3,
      style: [
        { selector: "node", style: { label: "data(label)", color: "#dbe6fb", "font-size": 10, "text-valign": "bottom", "text-margin-y": 5, "text-wrap": "ellipsis", "text-max-width": "120px", "background-color": "data(color)", shape: "data(shape)" as never, width: 26, height: 26, "border-width": 1.5, "border-color": "#060a13", "text-outline-color": "#060a13", "text-outline-width": 2 } },
        { selector: "edge", style: { width: 1.4, "line-color": "#3b4d6e", "target-arrow-color": "#3b4d6e", "target-arrow-shape": "triangle", "curve-style": "bezier", label: "data(label)", "font-size": 8, color: "#8597b8", "text-rotation": "autorotate", "text-outline-color": "#060a13", "text-outline-width": 2, "line-style": "data(style)" as never } },
        { selector: ":selected", style: { "border-color": "#22d3ee", "border-width": 3, "line-color": "#22d3ee", "target-arrow-color": "#22d3ee" } },
        { selector: ".dim", style: { opacity: 0.15 } },
        { selector: ".hit", style: { "border-color": "#fbbf24", "border-width": 3 } },
      ],
    });
    c.on("tap", "node", (ev) => {
      const id = ev.target.id();
      if (connectRef.current && connectRef.current !== id) {
        setEdgeForm({ from: connectRef.current, to: id, relation: "connected to", confidence: "moderate", date: new Date().toISOString().slice(0, 10), source: emptyRef() });
        setConnectFrom(null);
        return;
      }
      setSelected({ kind: "node", id });
    });
    c.on("tap", "edge", (ev) => setSelected({ kind: "edge", id: ev.target.id() }));
    c.on("tap", (ev) => {
      if (ev.target === c) setSelected(null);
    });
    cy.current = c;
    return () => c.destroy();
  }, []);

  // sync elements
  const sig = nodes.map((n) => n.id).sort().join() + "|" + shownEdges.map((e) => e.id).sort().join() + "|" + [...typeFilter].join();
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    const visible = nodes.filter((n) => typeFilter.has(n.type));
    const vis = new Set(visible.map((n) => n.id));
    c.elements().remove();
    c.add([
      ...visible.map((n) => {
        const t = NODE_TYPES.find((x) => x.id === n.type) ?? NODE_TYPES[9];
        return { group: "nodes" as const, data: { id: n.id, label: n.label, color: t.color, shape: t.shape } };
      }),
      ...shownEdges.filter((e) => vis.has(e.from) && vis.has(e.to)).map((e) => ({ group: "edges" as const, data: { id: e.id, source: e.from, target: e.to, label: e.relation, style: e.confidence === "high" ? "solid" : e.confidence === "moderate" ? "dashed" : "dotted" } })),
    ]);
    c.layout({ name: layout, animate: false, fit: true, padding: 40, ...(layout === "cose" ? { nodeRepulsion: () => 9000, idealEdgeLength: () => 90 } : {}) } as cytoscape.LayoutOptions).run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, layout]);

  // labels can change without structural change
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    for (const n of nodes) c.getElementById(n.id).data("label", n.label);
    for (const e of shownEdges) c.getElementById(e.id).data({ label: e.relation, style: e.confidence === "high" ? "solid" : e.confidence === "moderate" ? "dashed" : "dotted" });
  }, [nodes, shownEdges]);

  // search highlight
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    c.elements().removeClass("dim hit");
    if (!q.trim()) return;
    const hits = c.nodes().filter((n) => String(n.data("label")).toLowerCase().includes(q.toLowerCase()));
    if (!hits.length) return;
    c.elements().addClass("dim");
    const hood = hits.closedNeighborhood();
    hood.removeClass("dim");
    hits.addClass("hit");
    c.animate({ fit: { eles: hood, padding: 60 } }, { duration: 300 });
  }, [q, sig]);

  const selNode = selected?.kind === "node" ? nodes.find((n) => n.id === selected.id) : undefined;
  const selEdge = selected?.kind === "edge" ? edges.find((e) => e.id === selected.id) : undefined;
  const label = (id: string) => nodes.find((n) => n.id === id)?.label ?? "?";

  const saveNode = async () => {
    if (!nodeForm?.label?.trim()) return toast("Give the item a name", "bad");
    if (!nodeForm.source || !refIsValid(nodeForm.source)) return toast("Add a source reference", "bad");
    await db.nodes.put({ id: nodeForm.id ?? uid(), projectId: nodeForm.projectId || undefined, label: nodeForm.label.trim(), type: nodeForm.type ?? "organization", notes: nodeForm.notes ?? "", source: nodeForm.source, createdAt: nodeForm.createdAt ?? Date.now() });
    setNodeForm(null);
  };
  const saveEdge = async () => {
    if (!edgeForm?.from || !edgeForm.to || edgeForm.from === edgeForm.to) return toast("Choose two different items", "bad");
    if (!edgeForm.relation?.trim()) return toast("Describe the relationship", "bad");
    if (!edgeForm.source || !refIsValid(edgeForm.source)) return toast("Every relationship needs a source", "bad");
    const fromNode = nodes.find((n) => n.id === edgeForm.from);
    await db.edges.put({ id: edgeForm.id ?? uid(), projectId: edgeForm.projectId ?? fromNode?.projectId, from: edgeForm.from, to: edgeForm.to, relation: edgeForm.relation.trim(), description: edgeForm.description ?? "", date: edgeForm.date ?? "", confidence: edgeForm.confidence ?? "moderate", source: edgeForm.source, createdAt: edgeForm.createdAt ?? Date.now() });
    setEdgeForm(null);
  };
  const exportJSON = () => download(`graph-${stamp()}.json`, JSON.stringify({ app: "atelier-osint", kind: "graph", exportedAt: new Date().toISOString(), nodes, edges: shownEdges }, null, 2), "application/json");
  const exportPNG = () => {
    const c = cy.current;
    if (!c) return;
    const data = c.png({ full: true, scale: 2, bg: "#060a13", output: "blob" }) as unknown as Blob;
    download(`graph-${stamp()}.png`, data);
  };
  const importJSON = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== "atelier-osint" || j.kind !== "graph") throw new Error("Not an ATELIER OSINT graph export");
      const map: Record<string, string> = {};
      const pid = project !== "all" && project !== "none" ? project : undefined;
      await db.nodes.bulkAdd(j.nodes.map((n: GraphNode) => { map[n.id] = uid(); return { ...n, id: map[n.id], projectId: pid }; }));
      await db.edges.bulkAdd(j.edges.filter((e: GraphEdge) => map[e.from] && map[e.to]).map((e: GraphEdge) => ({ ...e, id: uid(), from: map[e.from], to: map[e.to], projectId: pid })));
      toast(`Imported ${j.nodes.length} items`);
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col lg:h-screen">
      <PageHeader
        icon={<Share2 className="size-5" />}
        title="Relationship Graph"
        subtitle="Connect organizations, institutions, countries, places, events, documents and infrastructure. Every relationship carries a source, date, description and confidence (solid = high, dashed = moderate, dotted = low)."
        actions={
          <>
            <Select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
              <option value="all">All projects</option>
              <option value="none">Not in a project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </Select>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNodeForm({ type: "organization", projectId: project !== "all" && project !== "none" ? project : undefined, source: emptyRef() })}>Item</Button>
            <Button icon={<GitBranchPlus className="size-4" />} disabled={nodes.length < 2} onClick={() => setEdgeForm({ relation: "connected to", confidence: "moderate", date: new Date().toISOString().slice(0, 10), source: emptyRef() })}>Relationship</Button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2 size-4 text-dim" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" className="h-8 w-48 pl-8 text-xs" aria-label="Search graph" />
        </div>
        <Select value={layout} onChange={(e) => setLayout(e.target.value)} className="h-8 text-xs" aria-label="Layout">
          <option value="cose">Force-directed</option>
          <option value="concentric">Concentric</option>
          <option value="breadthfirst">Hierarchy</option>
          <option value="circle">Circle</option>
          <option value="grid">Grid</option>
        </Select>
        <Button size="sm" icon={<Maximize2 className="size-3.5" />} onClick={() => cy.current?.fit(undefined, 40)}>Fit</Button>
        <Button size="sm" icon={<ImageDown className="size-3.5" />} onClick={exportPNG} disabled={!nodes.length}>PNG</Button>
        <Button size="sm" icon={<Download className="size-3.5" />} onClick={exportJSON} disabled={!nodes.length}>JSON</Button>
        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-line-2 bg-raised px-2.5 text-xs hover:bg-line-2"><Upload className="size-3.5" /> Import<input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importJSON(e.target.files[0])} /></label>
        {connectFrom && <Badge tone="cyan">Click another item to connect from "{label(connectFrom)}" · <button onClick={() => setConnectFrom(null)} className="underline">cancel</button></Badge>}
        <span className="ml-auto text-[11px] text-dim">{nodes.length} items · {shownEdges.length} relationships</span>
      </div>
      <div className="flex flex-wrap gap-1.5 border-b border-line bg-panel/60 px-4 py-1.5">
        {NODE_TYPES.map((t) => (
          <button key={t.id} onClick={() => setTypeFilter((s) => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} className={"flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] " + (typeFilter.has(t.id) ? "text-text" : "text-dim line-through")}>
            <span className="size-2 rounded-full" style={{ background: t.color }} /> {t.label}
          </button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="absolute inset-0" aria-label="Relationship graph canvas" />
        {nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Card className="max-w-md"><Empty icon={<Share2 className="size-10" />} title="No items in this graph" action={<Button variant="primary" onClick={() => setNodeForm({ type: "organization", source: emptyRef(), projectId: project !== "all" && project !== "none" ? project : undefined })}>Add the first item</Button>}>Add items here, or use "Add to graph" on map cards and country profiles. Then connect them with sourced relationships.</Empty></Card>
          </div>
        )}
        {(selNode || selEdge) && (
          <Card className="absolute right-3 top-3 z-10 max-h-[calc(100%-1.5rem)] w-[340px] overflow-y-auto shadow-2xl">
            <div className="flex items-start gap-2 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] uppercase tracking-wide text-cyan-400/80">{selNode ? NODE_TYPES.find((t) => t.id === selNode.type)?.label : "Relationship"}</div>
                <h3 className="font-semibold text-text">{selNode ? selNode.label : `${label(selEdge!.from)} → ${selEdge!.relation} → ${label(selEdge!.to)}`}</h3>
              </div>
              <button onClick={() => setSelected(null)} className="rounded p-1 text-muted hover:bg-raised" aria-label="Close"><X className="size-4" /></button>
            </div>
            <div className="space-y-2 px-4 py-3 text-[13px]">
              {selNode && (
                <>
                  {selNode.notes && <p className="whitespace-pre-wrap text-text/90">{selNode.notes}</p>}
                  <div className="text-[11px] text-dim">Source: {selNode.source.url ? <ExtLink href={selNode.source.url}>{refLabel(selNode.source)}</ExtLink> : refLabel(selNode.source)}</div>
                  <div className="pt-1 text-[11px] font-medium uppercase tracking-wide text-dim">Relationships</div>
                  <ul className="space-y-1">
                    {shownEdges.filter((e) => e.from === selNode.id || e.to === selNode.id).map((e) => (
                      <li key={e.id}><button className="text-left text-[12px] text-text hover:text-cyan-200" onClick={() => setSelected({ kind: "edge", id: e.id })}>{e.from === selNode.id ? `→ ${e.relation} → ${label(e.to)}` : `← ${label(e.from)} (${e.relation})`}</button></li>
                    ))}
                  </ul>
                </>
              )}
              {selEdge && (
                <>
                  <div className="flex gap-2"><Badge tone={selEdge.confidence === "high" ? "ok" : selEdge.confidence === "moderate" ? "warn" : "bad"}>{selEdge.confidence} confidence</Badge>{selEdge.date && <Badge tone="muted">{selEdge.date}</Badge>}</div>
                  {selEdge.description && <p className="text-text/90">{selEdge.description}</p>}
                  <div className="text-[11px] text-dim">Source: {selEdge.source.url ? <ExtLink href={selEdge.source.url}>{refLabel(selEdge.source)}</ExtLink> : refLabel(selEdge.source)}</div>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2.5">
              {selNode && <Button size="sm" icon={<GitBranchPlus className="size-3.5" />} onClick={() => { setConnectFrom(selNode.id); setSelected(null); }}>Connect</Button>}
              <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => (selNode ? setNodeForm(selNode) : setEdgeForm(selEdge!))}>Edit</Button>
              <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={async () => {
                if (selNode) {
                  if (!(await confirmDialog(`Delete "${selNode.label}" and its relationships?`))) return;
                  await db.edges.where("from").equals(selNode.id).delete();
                  await db.edges.where("to").equals(selNode.id).delete();
                  await db.nodes.delete(selNode.id);
                } else if (selEdge) {
                  if (!(await confirmDialog("Delete this relationship?"))) return;
                  await db.edges.delete(selEdge.id);
                }
                setSelected(null);
              }}>Delete</Button>
            </div>
          </Card>
        )}
      </div>

      {nodeForm && (
        <Modal open onClose={() => setNodeForm(null)} title={nodeForm.id ? "Edit item" : "Add research item"} wide footer={<><Button variant="ghost" onClick={() => setNodeForm(null)}>Cancel</Button><Button variant="primary" onClick={saveNode}>Save</Button></>}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
              <Field label="Name"><Input value={nodeForm.label ?? ""} onChange={(e) => setNodeForm({ ...nodeForm, label: e.target.value })} autoFocus /></Field>
              <Field label="Type"><Select value={nodeForm.type} onChange={(e) => setNodeForm({ ...nodeForm, type: e.target.value as NodeType })} className="w-full">{NODE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
            </div>
            <Field label="Project"><Select value={nodeForm.projectId ?? ""} onChange={(e) => setNodeForm({ ...nodeForm, projectId: e.target.value || undefined })} className="w-full"><option value="">— None —</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
            <Field label="Notes"><Textarea rows={3} value={nodeForm.notes ?? ""} onChange={(e) => setNodeForm({ ...nodeForm, notes: e.target.value })} /></Field>
            <SourceRefInput value={nodeForm.source ?? emptyRef()} onChange={(r) => setNodeForm({ ...nodeForm, source: r })} projectId={nodeForm.projectId} />
            <p className="text-[11px] text-dim">Use this graph for organizations, institutions, places, events, documents and infrastructure. Do not build profiles of private individuals.</p>
          </div>
        </Modal>
      )}
      {edgeForm && (
        <Modal open onClose={() => setEdgeForm(null)} title={edgeForm.id ? "Edit relationship" : "New relationship"} wide footer={<><Button variant="ghost" onClick={() => setEdgeForm(null)}>Cancel</Button><Button variant="primary" onClick={saveEdge}>Save</Button></>}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="From"><Select value={edgeForm.from ?? ""} onChange={(e) => setEdgeForm({ ...edgeForm, from: e.target.value })} className="w-full"><option value="">Choose…</option>{nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</Select></Field>
              <Field label="Relationship">
                <Input list="relations" value={edgeForm.relation ?? ""} onChange={(e) => setEdgeForm({ ...edgeForm, relation: e.target.value })} />
                <datalist id="relations">{RELATIONS.map((r) => <option key={r} value={r} />)}</datalist>
              </Field>
              <Field label="To"><Select value={edgeForm.to ?? ""} onChange={(e) => setEdgeForm({ ...edgeForm, to: e.target.value })} className="w-full"><option value="">Choose…</option>{nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</Select></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date (as of)"><Input value={edgeForm.date ?? ""} onChange={(e) => setEdgeForm({ ...edgeForm, date: e.target.value })} placeholder="YYYY-MM-DD" /></Field>
              <Field label="Confidence"><Select value={edgeForm.confidence} onChange={(e) => setEdgeForm({ ...edgeForm, confidence: e.target.value as Confidence })} className="w-full"><option value="high">High</option><option value="moderate">Moderate</option><option value="low">Low</option></Select></Field>
            </div>
            <Field label="Description"><Textarea rows={2} value={edgeForm.description ?? ""} onChange={(e) => setEdgeForm({ ...edgeForm, description: e.target.value })} /></Field>
            <SourceRefInput value={edgeForm.source ?? emptyRef()} onChange={(r) => setEdgeForm({ ...edgeForm, source: r })} />
          </div>
        </Modal>
      )}
    </div>
  );
}
