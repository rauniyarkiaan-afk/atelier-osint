import { useEffect, useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Upload } from "lucide-react";
import { db, uid, sha256, type Evidence, type Verification } from "../lib/db";
import { Button, Field, Input, Modal, Select, Textarea, toast } from "./ui";

export const VERIFICATION_OPTIONS: { id: Verification; label: string }[] = [
  { id: "unverified", label: "Unverified" },
  { id: "partially-verified", label: "Partially verified" },
  { id: "verified", label: "Verified" },
  { id: "disputed", label: "Disputed" },
  { id: "false", label: "Shown to be false" },
];
export const KIND_OPTIONS: Evidence["kind"][] = ["webpage", "article", "document", "image", "note", "reference", "dataset"];

type Draft = Partial<Evidence>;
let draft: Draft | null = null;
const subs = new Set<() => void>();
/** Open the global "save to evidence" dialog, pre-filled. Pass an id to edit an existing item. */
export function openSaveEvidence(prefill: Draft) {
  draft = prefill;
  subs.forEach((s) => s());
}
const close = () => {
  draft = null;
  subs.forEach((s) => s());
};

export function SaveEvidenceHost() {
  const d = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => draft,
  );
  if (!d) return null;
  return <EvidenceDialog initial={d} onClose={close} />;
}

function EvidenceDialog({ initial, onClose }: { initial: Draft; onClose: () => void }) {
  const projects = useLiveQuery(() => db.projects.orderBy("updatedAt").reverse().toArray(), []) ?? [];
  const [e, setE] = useState<Draft>({ kind: "webpage", verification: "unverified", tags: [], collectedAt: Date.now(), ...initial });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = !!initial.id;
  useEffect(() => {
    if (!initial.projectId && !editing) {
      const last = localStorage.getItem("atelier-osint:last-project");
      if (last) setE((x) => ({ ...x, projectId: last }));
    }
  }, [initial.projectId, editing]);

  const set = <K extends keyof Evidence>(k: K, v: Evidence[K]) => setE((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!e.title?.trim()) return toast("Give the evidence a title", "bad");
    if (!e.source?.trim() && !e.url?.trim() && !file) return toast("Every evidence item needs a source (publisher, URL, or uploaded file)", "bad");
    setSaving(true);
    try {
      const row: Evidence = {
        id: e.id ?? uid(),
        projectId: e.projectId || undefined,
        title: e.title.trim(),
        kind: e.kind ?? "webpage",
        source: e.source?.trim() || (file ? `Uploaded file: ${file.name}` : e.url ?? ""),
        url: e.url?.trim() || undefined,
        collectedAt: e.collectedAt ?? Date.now(),
        eventDate: e.eventDate || undefined,
        description: e.description ?? "",
        verification: e.verification ?? "unverified",
        tags: e.tags ?? [],
        lat: e.lat,
        lon: e.lon,
        file: e.file,
        fileName: e.fileName,
        mime: e.mime,
        size: e.size,
        sha256: e.sha256,
      };
      if (file) {
        row.file = file;
        row.fileName = file.name;
        row.mime = file.type || "application/octet-stream";
        row.size = file.size;
        row.sha256 = await sha256(file);
        if (!e.kind || e.kind === "webpage") row.kind = file.type.startsWith("image/") ? "image" : "document";
      }
      await db.evidence.put(row);
      if (row.projectId) {
        localStorage.setItem("atelier-osint:last-project", row.projectId);
        await db.projects.update(row.projectId, { updatedAt: Date.now() });
      }
      toast(editing ? "Evidence updated" : "Saved to evidence library");
      onClose();
    } catch (err) {
      toast(`Could not save: ${(err as Error).message}`, "bad");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Edit evidence" : "Save to evidence library"}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={saving}>
            {editing ? "Save changes" : "Save evidence"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" className="sm:col-span-2">
          <Input value={e.title ?? ""} onChange={(x) => set("title", x.target.value)} autoFocus />
        </Field>
        <Field label="Source (publisher / origin)" hint="Required. Who published it or where it came from.">
          <Input value={e.source ?? ""} onChange={(x) => set("source", x.target.value)} placeholder="e.g. USGS, Reuters, Ministry press office" />
        </Field>
        <Field label="Source URL">
          <Input value={e.url ?? ""} onChange={(x) => set("url", x.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Type">
          <Select value={e.kind} onChange={(x) => set("kind", x.target.value as Evidence["kind"])} className="w-full">
            {KIND_OPTIONS.map((k) => (
              <option key={k} value={k}>
                {k[0].toUpperCase() + k.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Verification status">
          <Select value={e.verification} onChange={(x) => set("verification", x.target.value as Verification)} className="w-full">
            {VERIFICATION_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Research project">
          <Select value={e.projectId ?? ""} onChange={(x) => set("projectId", x.target.value || undefined)} className="w-full">
            <option value="">— Library only (no project) —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Event date (optional)" hint="When the documented event happened, if known.">
          <Input type="date" value={e.eventDate?.slice(0, 10) ?? ""} onChange={(x) => set("eventDate", x.target.value)} />
        </Field>
        <Field label="Description / why it matters" className="sm:col-span-2">
          <Textarea rows={4} value={e.description ?? ""} onChange={(x) => set("description", x.target.value)} />
        </Field>
        <Field label="Tags (comma separated)">
          <Input value={(e.tags ?? []).join(", ")} onChange={(x) => set("tags", x.target.value.split(",").map((t) => t.trim()).filter(Boolean))} />
        </Field>
        <Field label="Attach file (stored only in this browser)" hint={e.fileName && !file ? `Current file: ${e.fileName}` : "A SHA-256 fingerprint is recorded for integrity."}>
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-line-2 bg-panel-2 px-3 text-sm text-muted hover:border-cyan-500/50">
            <Upload className="size-4" />
            <span className="truncate">{file ? file.name : "Choose file…"}</span>
            <input type="file" className="hidden" onChange={(x) => setFile(x.target.files?.[0] ?? null)} />
          </label>
        </Field>
      </div>
    </Modal>
  );
}
