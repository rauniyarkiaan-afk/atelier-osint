import type { ReactNode } from "react";
import { ResponsiveContainer } from "recharts";

export const AXIS = { stroke: "#26385c", tick: { fill: "#8597b8", fontSize: 11 }, tickLine: false } as const;
export const GRID = { stroke: "#1b2944", strokeDasharray: "3 3", vertical: false } as const;
export const TOOLTIP = {
  contentStyle: { background: "#0b1220", border: "1px solid #26385c", borderRadius: 6, fontSize: 12, color: "#dbe6fb" },
  labelStyle: { color: "#8597b8" },
  itemStyle: { color: "#dbe6fb" },
  cursor: { fill: "rgba(34,211,238,0.06)" },
} as const;
export const PALETTE = ["#22d3ee", "#3b82f6", "#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#fb923c", "#94a3b8", "#f87171", "#2dd4bf"];

export function ChartBox({ height = 220, children }: { height?: number; children: ReactNode }) {
  return (
    <div style={{ height }} className="w-full px-2 py-3">
      <ResponsiveContainer width="100%" height="100%">
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}

/** Simple horizontal bar list (HTML) — readable on phones and needs no chart library. */
export function BarList({ rows, color = "#22d3ee", format = (n: number) => n.toLocaleString(), onClick }: { rows: { label: string; value: number; hint?: string; display?: string }[]; color?: string; format?: (n: number) => string; onClick?: (label: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5 px-4 py-3">
      {rows.map((r) => (
        <li key={r.label}>
          <button disabled={!onClick} onClick={() => onClick?.(r.label)} className="group block w-full text-left disabled:cursor-default">
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="truncate text-text group-enabled:group-hover:text-cyan-200" title={r.hint ?? r.label}>
                {r.label}
              </span>
              <span className="shrink-0 font-mono text-muted">{r.display ?? format(r.value)}</span>
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-raised">
              <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
