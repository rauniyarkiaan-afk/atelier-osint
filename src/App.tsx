import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import {
  LayoutDashboard, Globe2, Newspaper, Plane, Ship, CloudSun, Factory, Flag, Wrench, FolderKanban, Share2, Archive, Bot, FileText, Settings as SettingsIcon, Menu, X, Radar, Cctv, ShieldCheck,
} from "lucide-react";
import { useHashRoute } from "./lib/hooks";
import { useHealth, hasProxy, getServerStatus } from "./lib/net";
import { ConfirmHost, Loading, Toaster, cx } from "./components/ui";
import { SaveEvidenceHost } from "./components/SaveEvidence";
import { ErrorBoundary } from "./components/ErrorBoundary";

const pages: Record<string, ComponentType<{ params: URLSearchParams }>> = {
  overview: lazy(() => import("./pages/Overview")),
  map: lazy(() => import("./pages/MapRoute")),
  cameras: lazy(() => import("./pages/Cameras")),
  news: lazy(() => import("./pages/News")),
  aviation: lazy(() => import("./pages/Aviation")),
  maritime: lazy(() => import("./pages/Maritime")),
  weather: lazy(() => import("./pages/Weather")),
  infrastructure: lazy(() => import("./pages/Infrastructure")),
  countries: lazy(() => import("./pages/Countries")),
  tools: lazy(() => import("./pages/Tools")),
  workspaces: lazy(() => import("./pages/Workspaces")),
  graph: lazy(() => import("./pages/Graph")),
  evidence: lazy(() => import("./pages/Evidence")),
  assistant: lazy(() => import("./pages/Assistant")),
  reports: lazy(() => import("./pages/Reports")),
  settings: lazy(() => import("./pages/Settings")),
  security: lazy(() => import("./pages/Security")),
};

const NAV: { id: string; label: string; icon: ComponentType<{ className?: string }>; group?: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "Monitor" },
  { id: "map", label: "Global Intelligence Map", icon: Globe2 },
  { id: "cameras", label: "Live Cameras", icon: Cctv },
  { id: "news", label: "World News", icon: Newspaper },
  { id: "aviation", label: "Aviation Intelligence", icon: Plane },
  { id: "maritime", label: "Maritime Intelligence", icon: Ship },
  { id: "weather", label: "Weather Intelligence", icon: CloudSun },
  { id: "infrastructure", label: "Infrastructure", icon: Factory },
  { id: "countries", label: "Country Profiles", icon: Flag },
  { id: "tools", label: "OSINT Research Tools", icon: Wrench, group: "Investigate" },
  { id: "workspaces", label: "Investigation Workspaces", icon: FolderKanban },
  { id: "graph", label: "Relationship Graph", icon: Share2 },
  { id: "evidence", label: "Evidence Library", icon: Archive },
  { id: "assistant", label: "AI Intelligence Assistant", icon: Bot, group: "Analyze" },
  { id: "reports", label: "Report Generator", icon: FileText },
  { id: "settings", label: "Settings", icon: SettingsIcon, group: "System" },
  { id: "security", label: "Security Check", icon: ShieldCheck },
];

export default function App() {
  const [path, params] = useHashRoute();
  const [open, setOpen] = useState(false);
  const root = path.split("/")[0];
  const Page = pages[root] ?? pages.overview;
  // The command-centre map is full-bleed: the navigation becomes a slide-over.
  const immersive = root === "map" && params.get("classic") !== "1";
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener("atelier:menu", h);
    return () => window.removeEventListener("atelier:menu", h);
  }, []);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    void hasProxy();
  }, []);
  useEffect(() => {
    const label = NAV.find((n) => n.id === root)?.label;
    document.title = label ? `${label} · ATELIER OSINT` : "ATELIER OSINT";
  }, [root]);

  return (
    <div className="flex h-full">
      <aside className={cx("fixed inset-y-0 left-0 z-[1500] flex w-64 flex-col border-r border-line bg-[#070c17] transition-transform", !immersive && "lg:static lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
          <Radar className="size-6 text-cyan-400" />
          <div className="leading-tight">
            <div className="text-[13px] font-bold tracking-[0.14em] text-text">ATELIER OSINT</div>
            <div className="text-[10px] text-dim">Open-source intelligence · Atelier AI</div>
          </div>
          <button className={cx("ml-auto rounded p-1 text-muted hover:bg-raised", !immersive && "lg:hidden")} onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="size-4" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {NAV.map((n) => (
            <div key={n.id}>
              {n.group && <div className="mb-1 mt-3 px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim first:mt-0">{n.group}</div>}
              <a
                href={`#/${n.id}`}
                aria-current={root === n.id ? "page" : undefined}
                className={cx("flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px]", root === n.id ? "bg-cyan-500/10 text-cyan-200" : "text-muted hover:bg-raised hover:text-text")}
              >
                <n.icon className={cx("size-4 shrink-0", root === n.id ? "text-cyan-400" : "")} />
                {n.label}
              </a>
            </div>
          ))}
        </nav>
        <StatusFooter />
      </aside>
      {open && <div className={cx("fixed inset-0 z-[1400] bg-black/50", !immersive && "lg:hidden")} onClick={() => setOpen(false)} />}

      <main className="flex min-w-0 flex-1 flex-col">
        <div className={cx("flex h-12 items-center gap-3 border-b border-line bg-panel px-3 lg:hidden", immersive && "hidden")}>
          <button className="rounded p-1.5 text-muted hover:bg-raised" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <span className="text-[13px] font-bold tracking-[0.14em]">ATELIER OSINT</span>
        </div>
        <div className={cx("min-h-0 flex-1", immersive ? "overflow-hidden" : "overflow-y-auto")}>
          <ErrorBoundary key={root}>
            <Suspense fallback={<Loading label="Loading module…" className="p-8" />}>
              <Page params={params} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
      <SaveEvidenceHost />
      <ConfirmHost />
      <Toaster />
    </div>
  );
}

function StatusFooter() {
  const health = useHealth();
  const entries = Object.entries(health).filter(([, h]) => h.status !== "idle");
  const ok = entries.filter(([, h]) => h.status === "ok").length;
  const bad = entries.filter(([, h]) => h.status === "error").length;
  const server = getServerStatus();
  return (
    <a href="#/settings?tab=sources" className="block border-t border-line px-4 py-3 text-[11px] text-dim hover:bg-raised">
      <div className="flex items-center gap-2">
        <span className={cx("size-2 rounded-full", bad ? "bg-amber-400" : ok ? "bg-emerald-400" : "bg-slate-500")} />
        <span>
          Sources: {ok} ok{bad ? `, ${bad} failing` : ""}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className={cx("size-2 rounded-full", server.ok ? (server.ai?.configured ? "bg-emerald-400" : "bg-amber-400") : "bg-slate-500")} />
        <span>{server.ok ? (server.ai?.configured ? `Atelier AI: ${server.ai.provider}` : "Server up · AI key not set") : "Static mode (no server)"}</span>
      </div>
      <div className="mt-1.5 text-[10px] text-dim/80">Research data stays in this browser.</div>
    </a>
  );
}
