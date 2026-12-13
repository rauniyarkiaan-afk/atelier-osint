import { useLiveQuery } from "dexie-react-hooks";
import { db, type SourceRef } from "../lib/db";
import { Field, Input, Select } from "./ui";

export const emptyRef = (): SourceRef => ({ kind: "url", label: "", url: "" });
export function refIsValid(r: SourceRef) {
  if (r.kind === "evidence") return !!r.evidenceId;
  if (r.kind === "url") return !!(r.url?.trim() || r.label.trim());
  return !!r.label.trim();
}

/** Every research item must cite where it came from. "Analyst observation" is allowed but labelled as such. */
export function SourceRefInput({ value, onChange, projectId, label = "Source reference" }: { value: SourceRef; onChange: (r: SourceRef) => void; projectId?: string; label?: string }) {
  const evidence = useLiveQuery(() => (projectId ? db.evidence.where({ projectId }).toArray() : db.evidence.orderBy("collectedAt").reverse().limit(200).toArray()), [projectId]) ?? [];
  return (
    <fieldset className="rounded-md border border-line p-3">
      <legend className="px-1 text-xs font-medium text-muted">{label} <span className="text-rose-300">*</span></legend>
      <div className="grid gap-2 sm:grid-cols-[160px_minmax(0,1fr)]">
        <Select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as SourceRef["kind"] })} aria-label="Source type">
          <option value="url">Web source / URL</option>
          <option value="evidence">Evidence item</option>
          <option value="document">Document</option>
          <option value="dataset">Dataset</option>
          <option value="analyst">Analyst observation</option>
        </Select>
        {value.kind === "evidence" ? (
          <Select
            value={value.evidenceId ?? ""}
            onChange={(e) => {
              const ev = evidence.find((x) => x.id === e.target.value);
              onChange({ ...value, evidenceId: e.target.value, label: ev?.title ?? "", url: ev?.url });
            }}
            aria-label="Evidence item"
          >
            <option value="">Choose evidence…</option>
            {evidence.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title.slice(0, 80)}
              </option>
            ))}
          </Select>
        ) : (
          <Input value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} placeholder={value.kind === "analyst" ? "Basis of the observation (e.g. comparison of sources A and B)" : "Publisher / title / dataset name"} aria-label="Source label" />
        )}
      </div>
      {(value.kind === "url" || value.kind === "document" || value.kind === "dataset") && (
        <Field label="URL (optional for documents)" className="mt-2">
          <Input value={value.url ?? ""} onChange={(e) => onChange({ ...value, url: e.target.value, accessedAt: Date.now() })} placeholder="https://…" />
        </Field>
      )}
      {value.kind === "analyst" && <p className="mt-1.5 text-[11px] text-amber-200/80">Analyst observations are your own reasoning. They are labelled as such in reports and never presented as sourced facts.</p>}
    </fieldset>
  );
}
