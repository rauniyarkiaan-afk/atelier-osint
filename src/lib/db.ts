// Local-first research storage in IndexedDB. Nothing here is uploaded anywhere.
import Dexie, { type EntityTable } from "dexie";

export type Verification = "unverified" | "partially-verified" | "verified" | "disputed" | "false";
export type Confidence = "low" | "moderate" | "high";
export type Reliability = "official" | "authoritative-dataset" | "established-media" | "other-media" | "community" | "user" | "unknown";

/** Every research item carries one of these. `kind: "analyst"` = the user's own observation, stated as such. */
export interface SourceRef {
  kind: "url" | "dataset" | "document" | "analyst" | "evidence";
  label: string;
  url?: string;
  evidenceId?: string;
  accessedAt?: number;
}

export interface Project {
  id: string;
  title: string;
  description: string;
  objectives: string[];
  tags: string[];
  status: "active" | "paused" | "closed";
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
}
export interface Note {
  id: string;
  projectId: string;
  title: string;
  body: string;
  source: SourceRef;
  aiGenerated?: boolean;
  createdAt: number;
  updatedAt: number;
}
export interface SourceLink {
  id: string;
  projectId: string;
  title: string;
  url: string;
  publisher: string;
  reliability: Reliability;
  notes: string;
  accessedAt: number;
}
export interface Evidence {
  id: string;
  projectId?: string;
  title: string;
  kind: "webpage" | "article" | "document" | "image" | "note" | "reference" | "dataset";
  source: string;
  url?: string;
  collectedAt: number;
  eventDate?: string;
  description: string;
  verification: Verification;
  tags: string[];
  file?: Blob;
  fileName?: string;
  mime?: string;
  size?: number;
  sha256?: string;
  lat?: number;
  lon?: number;
}
export interface Finding {
  id: string;
  projectId: string;
  statement: string;
  confidence: Confidence;
  basis: SourceRef[];
  createdAt: number;
}
export interface TimelineEntry {
  id: string;
  projectId: string;
  date: string; // ISO date or datetime
  title: string;
  description: string;
  source: SourceRef;
}
export type NodeType = "organization" | "company" | "institution" | "country" | "location" | "event" | "document" | "news" | "infrastructure" | "other";
export interface GraphNode {
  id: string;
  projectId?: string;
  label: string;
  type: NodeType;
  notes: string;
  source: SourceRef;
  createdAt: number;
}
export interface GraphEdge {
  id: string;
  projectId?: string;
  from: string;
  to: string;
  relation: string;
  description: string;
  date: string;
  confidence: Confidence;
  source: SourceRef;
  createdAt: number;
}
export interface ReportDoc {
  id: string;
  projectId?: string;
  type: string;
  title: string;
  markdown: string;
  data: unknown;
  createdAt: number;
}
export interface ChatMessage {
  role: "user" | "assistant" | "system-note";
  content: string;
  at: number;
  contexts?: string[];
  model?: string;
  sources?: { id: string; title: string; url?: string; reliability: string }[];
}
export interface Chat {
  id: string;
  title: string;
  projectId?: string;
  messages: ChatMessage[];
  /** Context packs attached to this conversation (numbered S1… in order). */
  packs?: { key: string; label: string; note?: string; docs: { title: string; url?: string; class: string; verification?: string; retrieved?: string; content: string }[] }[];
  createdAt: number;
  updatedAt: number;
}

export const db = new Dexie("atelier-osint") as Dexie & {
  projects: EntityTable<Project, "id">;
  notes: EntityTable<Note, "id">;
  sources: EntityTable<SourceLink, "id">;
  evidence: EntityTable<Evidence, "id">;
  findings: EntityTable<Finding, "id">;
  timeline: EntityTable<TimelineEntry, "id">;
  nodes: EntityTable<GraphNode, "id">;
  edges: EntityTable<GraphEdge, "id">;
  reports: EntityTable<ReportDoc, "id">;
  chats: EntityTable<Chat, "id">;
};

db.version(1).stores({
  projects: "id, title, status, updatedAt, *tags",
  notes: "id, projectId, updatedAt",
  sources: "id, projectId, accessedAt",
  evidence: "id, projectId, collectedAt, verification, kind, *tags",
  findings: "id, projectId, createdAt",
  timeline: "id, projectId, date",
  nodes: "id, projectId, type, label",
  edges: "id, projectId, from, to",
  reports: "id, projectId, createdAt",
  chats: "id, updatedAt, projectId",
});

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export async function sha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function refLabel(r?: SourceRef): string {
  if (!r) return "No source";
  if (r.kind === "analyst") return `Analyst note: ${r.label}`;
  return r.label || r.url || "Source";
}

export const PROJECT_TABLES = ["notes", "sources", "evidence", "findings", "timeline", "nodes", "edges", "reports"] as const;

/** Everything belonging to one project, for export or AI context. Files are listed, not embedded. */
export async function loadProjectBundle(projectId: string) {
  const [project, notes, sources, evidence, findings, timeline, nodes, edges] = await Promise.all([
    db.projects.get(projectId),
    db.notes.where({ projectId }).toArray(),
    db.sources.where({ projectId }).toArray(),
    db.evidence.where({ projectId }).toArray(),
    db.findings.where({ projectId }).toArray(),
    db.timeline.where({ projectId }).sortBy("date"),
    db.nodes.where({ projectId }).toArray(),
    db.edges.where({ projectId }).toArray(),
  ]);
  return { project, notes, sources, evidence: evidence.map(({ file, ...e }) => ({ ...e, hasFile: !!file })), findings, timeline, nodes, edges };
}
export type ProjectBundle = Awaited<ReturnType<typeof loadProjectBundle>>;

export async function deleteProject(projectId: string) {
  await db.transaction("rw", [db.projects, db.notes, db.sources, db.evidence, db.findings, db.timeline, db.nodes, db.edges, db.reports], async () => {
    await db.projects.delete(projectId);
    for (const t of [db.notes, db.sources, db.findings, db.timeline, db.nodes, db.edges, db.reports]) await (t as unknown as Dexie.Table).where({ projectId }).delete();
    // Evidence is kept in the library but unlinked, so collected material is never lost by accident.
    await db.evidence.where({ projectId }).modify({ projectId: undefined });
  });
}

/** Full backup (without binary files) and restore. */
export async function exportAll() {
  const out: Record<string, unknown[]> = {};
  for (const t of db.tables) {
    const rows = await t.toArray();
    out[t.name] = t.name === "evidence" ? (rows as Evidence[]).map(({ file, ...e }) => ({ ...e, hasFile: !!file })) : rows;
  }
  return { app: "atelier-osint", version: 1, exportedAt: new Date().toISOString(), tables: out };
}
export async function importAll(json: { app?: string; tables?: Record<string, unknown[]> }) {
  if (json.app !== "atelier-osint" || !json.tables) throw new Error("Not an ATELIER OSINT backup file.");
  let count = 0;
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) {
      const rows = json.tables![t.name];
      if (Array.isArray(rows)) {
        await t.bulkPut(rows as never[]);
        count += rows.length;
      }
    }
  });
  return count;
}
