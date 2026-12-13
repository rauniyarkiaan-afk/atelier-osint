import { useEffect, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { AlertTriangle, ExternalLink, Info, Loader2, RefreshCw, X } from "lucide-react";
import { SOURCES, ago, fmtTime, type Freshness } from "../lib/net";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "subtle" | "outline"; size?: "sm" | "md"; icon?: ReactNode; loading?: boolean };
export function Button({ variant = "subtle", size = "md", icon, loading, className, children, disabled, ...rest }: BtnProps) {
  const v = {
    primary: "bg-cyan-500/90 text-slate-950 hover:bg-cyan-400 font-semibold",
    subtle: "bg-raised text-text hover:bg-line-2 border border-line-2",
    outline: "border border-line-2 text-text hover:bg-raised",
    ghost: "text-muted hover:text-text hover:bg-raised",
    danger: "bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25",
  }[variant];
  const s = size === "sm" ? "h-8 px-2.5 text-xs gap-1.5" : "h-9 px-3.5 text-sm gap-2";
  return (
    <button {...rest} disabled={disabled || loading} className={cx("inline-flex items-center justify-center rounded-md whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed", v, s, className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cx("rounded-lg border border-line bg-panel", className)}>
      {children}
    </div>
  );
}
export function CardHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b border-line px-4 py-3">
      {icon && <div className="mt-0.5 text-cyan-400">{icon}</div>}
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  );
}

const TONES = {
  ok: "bg-emerald-500/12 text-emerald-300 border-emerald-500/25",
  warn: "bg-amber-500/12 text-amber-300 border-amber-500/25",
  bad: "bg-rose-500/12 text-rose-300 border-rose-500/25",
  info: "bg-sky-500/12 text-sky-300 border-sky-500/25",
  cyan: "bg-cyan-500/12 text-cyan-300 border-cyan-500/25",
  muted: "bg-slate-500/12 text-slate-300 border-slate-500/25",
  violet: "bg-violet-500/12 text-violet-300 border-violet-500/25",
} as const;
export type Tone = keyof typeof TONES;
export function Badge({ tone = "muted", children, title, className }: { tone?: Tone; children: ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap", TONES[tone], className)}>
      {children}
    </span>
  );
}

const FRESH: Record<Freshness, { label: string; tone: Tone; explain: string }> = {
  live: { label: "Live", tone: "ok", explain: "Updated continuously by the source." },
  "near-real-time": { label: "Near real-time", tone: "cyan", explain: "Updated within minutes by the source; not instantaneous." },
  delayed: { label: "Delayed", tone: "warn", explain: "Published after a curation or processing delay (hours or more)." },
  periodic: { label: "Periodic", tone: "muted", explain: "Updated occasionally (days to years)." },
  "static-snapshot": { label: "Static snapshot", tone: "muted", explain: "Bundled reference file; does not update by itself." },
  "on-demand": { label: "On demand", tone: "info", explain: "Queried live when you ask; reflects the source's current database." },
};
export function FreshnessBadge({ f }: { f: Freshness }) {
  const x = FRESH[f];
  return (
    <Badge tone={x.tone} title={x.explain}>
      {x.label}
    </Badge>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx("h-9 w-full rounded-md border border-line-2 bg-panel-2 px-3 text-sm text-text placeholder:text-dim focus:border-cyan-500/60 focus:outline-none", props.className)} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx("w-full rounded-md border border-line-2 bg-panel-2 px-3 py-2 text-sm text-text placeholder:text-dim focus:border-cyan-500/60 focus:outline-none", props.className)} />;
}
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx("h-9 rounded-md border border-line-2 bg-panel-2 px-2.5 text-sm text-text focus:border-cyan-500/60 focus:outline-none", className)}>
      {children}
    </select>
  );
}
export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-dim">{hint}</span>}
    </label>
  );
}
export function Checkbox({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 accent-cyan-500" />
      <span>
        <span className="text-text">{label}</span>
        {hint && <span className="block text-[11px] text-dim">{hint}</span>}
      </span>
    </label>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("size-4 animate-spin text-cyan-400", className)} />;
}
export function Loading({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={cx("flex items-center gap-2 px-4 py-6 text-sm text-muted", className)} role="status">
      <Spinner /> {label}
    </div>
  );
}
export function ErrorBox({ error, onRetry, title = "Source unavailable", className }: { error: string; onRetry?: () => void; title?: string; className?: string }) {
  return (
    <div className={cx("m-3 flex items-start gap-3 rounded-md border border-rose-500/25 bg-rose-500/8 px-3 py-2.5 text-sm", className)} role="alert">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-300" />
      <div className="min-w-0 flex-1">
        <div className="font-medium text-rose-200">{title}</div>
        <div className="mt-0.5 break-words text-xs text-rose-200/80">{error}</div>
      </div>
      {onRetry && (
        <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
export function Notice({ children, tone = "info", className }: { children: ReactNode; tone?: "info" | "warn"; className?: string }) {
  return (
    <div className={cx("flex items-start gap-2 rounded-md border px-3 py-2 text-xs", tone === "warn" ? "border-amber-500/25 bg-amber-500/8 text-amber-100/90" : "border-sky-500/20 bg-sky-500/6 text-sky-100/85", className)}>
      {tone === "warn" ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
      <div>{children}</div>
    </div>
  );
}
export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-dim">{icon}</div>}
      <div className="text-sm font-medium text-text">{title}</div>
      {children && <div className="mt-1 max-w-md text-xs text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-line bg-panel/60 px-5 py-4 lg:px-6">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          {icon && <span className="text-cyan-400">{icon}</span>}
          <h1 className="text-lg font-semibold tracking-tight text-text">{title}</h1>
        </div>
        {subtitle && <p className="mt-1 max-w-3xl text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone, icon, loading }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "cyan" | "warn" | "bad" | "ok"; icon?: ReactNode; loading?: boolean }) {
  const c = { cyan: "text-cyan-300", warn: "text-amber-300", bad: "text-rose-300", ok: "text-emerald-300" }[tone ?? "cyan"];
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-dim">
        {icon}
        {label}
      </div>
      <div className={cx("mt-1.5 font-mono text-2xl font-medium", c)}>{loading ? <Spinner /> : value}</div>
      {sub && <div className="mt-1 text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

/** Attribution line used under every data panel: which source, when fetched, link to the original. */
export function SourceLine({ sources, fetchedAt, url, extra }: { sources: string[]; fetchedAt?: number; url?: string; extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-4 py-2 text-[11px] text-dim">
      <span>
        Source:{" "}
        {sources.map((s, i) => {
          const info = SOURCES[s];
          return (
            <span key={s}>
              {i > 0 && ", "}
              <a href={info?.home ?? "#"} target="_blank" rel="noreferrer" className="text-muted hover:text-cyan-300">
                {info?.name ?? s}
              </a>
            </span>
          );
        })}
      </span>
      {fetchedAt && <span title={fmtTime(fetchedAt)}>Retrieved {ago(fetchedAt)}</span>}
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-cyan-300">
          Raw data <ExternalLink className="size-3" />
        </a>
      )}
      {extra}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[2000] flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx("w-full rounded-lg border border-line-2 bg-panel shadow-2xl", wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-raised hover:text-text" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx("flex gap-1 overflow-x-auto border-b border-line px-3", className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx("-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px]", value === t.id ? "border-cyan-400 text-text" : "border-transparent text-muted hover:text-text")}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded bg-raised px-1.5 text-[10px] text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- toasts
type Toast = { id: number; text: string; tone: "ok" | "bad" | "info" };
let toasts: Toast[] = [];
const toastSubs = new Set<() => void>();
export function toast(text: string, tone: Toast["tone"] = "ok") {
  const t = { id: Date.now() + Math.random(), text, tone };
  toasts = [...toasts, t];
  toastSubs.forEach((s) => s());
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    toastSubs.forEach((s) => s());
  }, 4200);
}
export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      toastSubs.add(cb);
      return () => toastSubs.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[3000] flex flex-col gap-2" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cx("pointer-events-auto max-w-sm rounded-md border px-3 py-2 text-sm shadow-lg", t.tone === "ok" ? "border-emerald-500/30 bg-emerald-950/90 text-emerald-100" : t.tone === "bad" ? "border-rose-500/30 bg-rose-950/90 text-rose-100" : "border-sky-500/30 bg-slate-900/95 text-sky-100")}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------- confirm dialog (promise-based)
let confirmState: { text: string; resolve: (v: boolean) => void; danger?: boolean } | null = null;
const confirmSubs = new Set<() => void>();
export function confirmDialog(text: string, danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState = { text, resolve, danger };
    confirmSubs.forEach((s) => s());
  });
}
export function ConfirmHost() {
  const [, force] = useState(0);
  useEffect(() => {
    const s = () => force((n) => n + 1);
    confirmSubs.add(s);
    return () => {
      confirmSubs.delete(s);
    };
  }, []);
  const close = (v: boolean) => {
    confirmState?.resolve(v);
    confirmState = null;
    force((n) => n + 1);
  };
  return (
    <Modal
      open={!!confirmState}
      onClose={() => close(false)}
      title="Please confirm"
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant={confirmState?.danger ? "danger" : "primary"} onClick={() => close(true)} autoFocus>
            Confirm
          </Button>
        </>
      }
    >
      <p className="text-sm text-text">{confirmState?.text}</p>
    </Modal>
  );
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,40%)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words text-text">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ExtLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={cx("inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 hover:underline", className)}>
      {children}
      <ExternalLink className="size-3 shrink-0 opacity-70" />
    </a>
  );
}
