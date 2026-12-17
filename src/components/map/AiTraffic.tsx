import { useEffect, useRef, useState } from "react";
import { Bot, Loader2 } from "lucide-react";
import { serverHeaders } from "../../lib/settings";

/** AI traffic count for one public DOT camera still: vehicle totals by type and a congestion level.
 *  Counts only. The server prompt forbids reading plates or identifying any vehicle or person. */
export interface TrafficCount {
  cars: number;
  trucks: number;
  buses: number;
  motorcycles: number;
  total: number;
  congestion: string;
  lanesVisible: number;
  conditions: string;
  summary: string;
  confidence: string;
  model: string;
  at: string;
}

export async function countTraffic(imageUrl: string): Promise<TrafficCount> {
  const r = await fetch("/api/vision", { method: "POST", headers: serverHeaders({ "content-type": "application/json" }), body: JSON.stringify({ imageUrl }) });
  const j = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Partial<TrafficCount> & { error?: string };
  if (!r.ok || j.error) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as TrafficCount;
}

const TONE: Record<string, string> = { "free-flow": "text-emerald-300", moderate: "text-amber-300", heavy: "text-orange-400", stopped: "text-rose-400" };

export function AiTraffic({ imageUrl }: { imageUrl?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState<TrafficCount[]>([]);
  const [auto, setAuto] = useState(false);
  const busyRef = useRef(false);
  const urlRef = useRef(imageUrl);
  urlRef.current = imageUrl;

  const run = async () => {
    const u = urlRef.current;
    if (!u || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErr(null);
    try {
      const c = await countTraffic(u + (u.includes("?") ? "&" : "?") + "t=" + Date.now());
      setHist((h) => [...h.slice(-19), c]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    setHist([]);
    setAuto(false);
    setErr(null);
  }, [imageUrl]);

  useEffect(() => {
    if (!auto) return;
    void run();
    const t = setInterval(() => void run(), 60_000);
    return () => clearInterval(t);
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!imageUrl) return <div className="text-[10px] text-muted">AI traffic count needs a still image; this camera only publishes video.</div>;
  const last = hist[hist.length - 1];
  const max = Math.max(1, ...hist.map((h) => h.total));
  return (
    <div className="space-y-1 rounded border border-cyan-500/20 bg-cyan-500/5 p-1.5">
      <div className="flex items-center gap-1.5">
        <button onClick={() => void run()} disabled={busy} className="inline-flex items-center gap-1 rounded border border-cyan-400/40 px-1.5 py-0.5 text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50">
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Bot className="size-3" />} AI traffic count
        </button>
        <label className="inline-flex items-center gap-1 text-muted">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> repeat every 60 s
        </label>
        {last && <span className="ml-auto truncate font-mono text-[9px] text-dim">{last.model}</span>}
      </div>
      {err && <div className="text-rose-300">{err}</div>}
      {last && (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-base font-semibold text-text">{last.total}</span>
            <span className="text-muted">vehicles</span>
            <span className={TONE[last.congestion] ?? "text-muted"}>{last.congestion}</span>
            <span className="text-muted">
              {last.cars} cars · {last.trucks} trucks · {last.buses} buses · {last.motorcycles} motorcycles
            </span>
          </div>
          {last.summary && (
            <div className="text-muted">
              {last.summary}
              {last.conditions ? ` Conditions: ${last.conditions}.` : ""}
            </div>
          )}
          {hist.length > 1 && (
            <div className="flex h-6 items-end gap-0.5" title="Vehicles counted in each run (oldest to newest)">
              {hist.map((h) => (
                <div key={h.at} className="w-1.5 bg-cyan-400/70" style={{ height: `${Math.max(8, (h.total / max) * 100)}%` }} />
              ))}
            </div>
          )}
          <div className="text-[9px] text-dim">AI estimate from the agency's public still image ({last.confidence} confidence). Counts only: no plates, faces or vehicle identification.</div>
        </>
      )}
    </div>
  );
}
