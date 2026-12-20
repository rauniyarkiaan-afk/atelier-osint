import { useState } from "react";
import { ShieldCheck, ShieldAlert, Play, Lock } from "lucide-react";
import { Card, Input, PageHeader, Spinner, cx } from "../components/ui";
import { serverHeaders } from "../lib/settings";

type Finding = { severity: "high" | "medium" | "low" | "info"; area: string; title: string; detail: string; fix?: string };
type Report = { at: string; ms: number; filesScanned: number; packagesChecked: number; findings: Finding[] };

const TONE: Record<Finding["severity"], string> = {
  high: "border-rose-500/40 bg-rose-500/10 text-rose-200",
  medium: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  low: "border-sky-500/30 bg-sky-500/5 text-sky-200",
  info: "border-line bg-panel-2 text-muted",
};

// The admin token is kept only for this browser tab (sessionStorage) and sent only to this site's own /api/security.
const KEY = "atelier.adminToken";

export default function SecurityPage() {
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY) ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rep, setRep] = useState<Report | null>(null);

  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      sessionStorage.setItem(KEY, token);
      const r = await fetch("/api/security", { headers: serverHeaders({ "x-admin-token": token }) });
      const j = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Report & { error?: string };
      if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
      setRep(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const counts = rep ? (["high", "medium", "low"] as const).map((s) => [s, rep.findings.filter((f) => f.severity === s).length] as const) : [];
  const clean = rep && counts.every(([, n]) => n === 0);
  return (
    <div>
      <PageHeader
        icon={<ShieldCheck className="size-5" />}
        title="Security Check"
        subtitle="Admin only. Scans this site's live code for leaked keys, checks every shipped package version for known vulnerabilities, and reviews security headers and server settings."
      />
      <div className="max-w-5xl space-y-4 p-4 lg:p-6">
        <Card className="p-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
          >
            <Lock className="size-4 text-muted" />
            <div className="min-w-[240px] flex-1">
              <Input type="password" autoComplete="off" placeholder="Admin token (OSINT_ADMIN_TOKEN)" value={token} onChange={(e) => setToken(e.target.value)} />
            </div>
            <button type="submit" disabled={busy || !token} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-cyan-500/90 px-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50">
              {busy ? <Spinner className="text-slate-950" /> : <Play className="size-4" />} Run security check
            </button>
          </form>
          <p className="mt-2 text-xs text-dim">The token stays in this browser tab only. Set OSINT_ADMIN_TOKEN in the Vercel project to turn the check on.</p>
          {err && <p className="mt-2 text-sm text-rose-300">{err}</p>}
        </Card>

        {rep && (
          <>
            <Card className="flex flex-wrap items-center gap-4 p-4">
              {clean ? <ShieldCheck className="size-8 text-emerald-400" /> : <ShieldAlert className="size-8 text-amber-400" />}
              <div className="flex-1">
                <div className="text-base font-semibold text-text">{clean ? "No problems found" : "Issues to fix"}</div>
                <div className="text-xs text-muted">
                  {rep.filesScanned} code files and {rep.packagesChecked} package versions checked in {(rep.ms / 1000).toFixed(1)} s · {new Date(rep.at).toLocaleString()}
                </div>
              </div>
              {counts.map(([s, n]) => (
                <div key={s} className={cx("rounded-md border px-3 py-1.5 text-center", TONE[s])}>
                  <div className="text-lg font-semibold">{n}</div>
                  <div className="text-[10px] uppercase tracking-wide">{s}</div>
                </div>
              ))}
            </Card>
            <div className="space-y-2">
              {rep.findings.map((f, i) => (
                <div key={i} className={cx("rounded-md border p-3", TONE[f.severity])}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] uppercase">{f.severity}</span>
                    <span className="text-[11px] text-dim">{f.area}</span>
                    <span className="font-medium text-text">{f.title}</span>
                  </div>
                  <div className="mt-1 break-words text-xs">{f.detail}</div>
                  {f.fix && <div className="mt-1 text-xs text-cyan-200">Fix: {f.fix}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
