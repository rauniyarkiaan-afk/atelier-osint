import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, Bot, ClipboardCopy, FileText, Flag, FolderKanban, Globe2, MessageSquarePlus, Newspaper, NotebookPen, Paperclip, Send, ShieldAlert, Trash2, X } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, Spinner, Textarea, confirmDialog, cx, toast } from "../components/ui";
import { db, uid, type Chat, type ChatMessage } from "../lib/db";
import { SYSTEM_PROMPT, CLAIM_LABELS, callAI, markupClaims, numberDocs, renderContext, packCountry, packEvidence, packHeadlines, packLiveEvents, packPasted, packProject, type ContextPack, type ContextDoc } from "../lib/ai";
import { useSettings } from "../lib/settings";
import { getServerStatus, hasProxy, fmtTime } from "../lib/net";
import { listCountries } from "../lib/sources/countries";
import { navigate } from "../lib/hooks";
import type { IntelItem } from "../lib/types";

const EXAMPLES: { q: string; packs: string[] }[] = [
  { q: "What are today's major international developments?", packs: ["news:(diplomacy OR summit OR election OR ceasefire OR sanctions OR \"united nations\")", "live"] },
  { q: "Summarize the latest public reports about current natural disasters, separating official data from media reports.", packs: ["live", "news:(earthquake OR flood OR wildfire OR cyclone OR hurricane OR typhoon OR volcano)"] },
  { q: "Explain the transportation infrastructure of Japan.", packs: ["country:JPN"] },
  { q: "Compare these two news reports.", packs: [] },
  { q: "Summarize the information collected in my research workspace.", packs: [] },
];

async function buildPack(key: string): Promise<ContextPack> {
  if (key === "live") return packLiveEvents();
  if (key.startsWith("country:")) return packCountry(key.slice(8));
  if (key.startsWith("project:")) return packProject(key.slice(8));
  if (key.startsWith("news:")) return packHeadlines(key.slice(5));
  if (key.startsWith("paste:")) return packPasted(key.slice(6));
  if (key.startsWith("evidence:")) return packEvidence(key.slice(9).split(","));
  throw new Error(`Unknown context: ${key}`);
}
function itemPack(i: IntelItem): ContextPack {
  return {
    key: `item:${i.id}`,
    label: `Map item: ${i.name}`,
    docs: [{ title: `${i.category ?? i.layer}: ${i.name}`, url: i.sourceUrl, class: i.reliability === "official" ? "official-data" : i.reliability === "news-report" ? "news-report" : "reference-data", retrieved: fmtTime(Date.now()), content: `${i.description ?? ""}\nLocation: ${i.lat}, ${i.lon}\nSource: ${i.sourceName}\nEvent time: ${i.eventTime ?? "—"}; updated: ${i.updated ?? "—"}\n${(i.facts ?? []).map(([k, v]) => `${k}: ${v}`).join("\n")}` }],
  };
}

export default function Assistant() {
  const settings = useSettings();
  const chats = useLiveQuery(() => db.chats.orderBy("updatedAt").reverse().toArray(), []) ?? [];
  const projects = useLiveQuery(() => db.projects.toArray(), []) ?? [];
  const [chatId, setChatId] = useState<string | null>(null);
  const chat = chats.find((c) => c.id === chatId) ?? null;
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<ContextPack[]>([]);
  const [loadingPacks, setLoadingPacks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ctxOpen, setCtxOpen] = useState(false);
  const [, setServerTick] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void hasProxy().then(() => setServerTick((n) => n + 1));
  }, []);

  const addPackKeys = async (keys: string[]) => {
    for (const k of keys) {
      setLoadingPacks((l) => [...l, k]);
      try {
        const p = await buildPack(k);
        setPending((ps) => (ps.some((x) => x.key === p.key) ? ps : [...ps, p]));
      } catch (e) {
        toast(`Could not attach context: ${(e as Error).message}`, "bad");
      } finally {
        setLoadingPacks((l) => l.filter((x) => x !== k));
      }
    }
  };

  // seeded from other pages
  useEffect(() => {
    const raw = sessionStorage.getItem("atelier-osint:assistant-seed");
    if (!raw) return;
    sessionStorage.removeItem("atelier-osint:assistant-seed");
    try {
      const seed = JSON.parse(raw) as { question: string; item?: IntelItem; packs?: string[] };
      setChatId(null);
      setInput(seed.question);
      if (seed.item) setPending([itemPack(seed.item)]);
      if (seed.packs?.length) void addPackKeys(seed.packs);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [chat?.messages.length, busy]);

  const allPacks = [...(chat?.packs ?? []), ...pending.filter((p) => !(chat?.packs ?? []).some((c) => c.key === p.key))] as ContextPack[];
  const docs = useMemo(() => numberDocs(allPacks), [JSON.stringify(allPacks.map((p) => p.key))]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text = input) => {
    const question = text.trim();
    if (!question || busy) return;
    setError("");
    setBusy(true);
    const now = Date.now();
    let current: Chat = chat ?? { id: uid(), title: question.slice(0, 70), messages: [], packs: [], createdAt: now, updatedAt: now };
    current = { ...current, packs: allPacks, messages: [...current.messages, { role: "user", content: question, at: now, contexts: pending.map((p) => p.label) }], updatedAt: now };
    await db.chats.put(current);
    setChatId(current.id);
    setInput("");
    setPending([]);
    try {
      const history = current.messages.filter((m) => m.role !== "system-note").slice(-8).map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
      const reply = await callAI([{ role: "system", content: SYSTEM_PROMPT }, { role: "system", content: renderContext(docs) }, ...history]);
      const msg: ChatMessage = { role: "assistant", content: reply.text, at: Date.now(), model: reply.model, sources: docs.map((d) => ({ id: d.id, title: d.title, url: d.url, reliability: d.class })) };
      await db.chats.update(current.id, { messages: [...current.messages, msg], updatedAt: Date.now() });
    } catch (e) {
      setError((e as Error).message);
      await db.chats.update(current.id, { messages: [...current.messages, { role: "system-note", content: `Request failed: ${(e as Error).message}`, at: Date.now() }], updatedAt: Date.now() });
    } finally {
      setBusy(false);
    }
  };

  const server = getServerStatus();
  const aiReady = settings.aiMode === "custom" ? !!settings.aiBaseUrl : settings.aiMode === "atelier" ? server.ok && !!server.ai?.configured : false;

  return (
    <div className="flex h-[calc(100vh-3rem)] lg:h-screen">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-panel md:flex">
        <div className="border-b border-line p-3">
          <Button className="w-full" icon={<MessageSquarePlus className="size-4" />} onClick={() => { setChatId(null); setPending([]); setInput(""); }}>New conversation</Button>
        </div>
        <ul className="flex-1 overflow-y-auto p-2">
          {chats.map((c) => (
            <li key={c.id} className="group flex items-center">
              <button onClick={() => { setChatId(c.id); setPending([]); }} className={cx("min-w-0 flex-1 truncate rounded px-2.5 py-2 text-left text-[13px]", c.id === chatId ? "bg-cyan-500/10 text-cyan-200" : "text-muted hover:bg-raised hover:text-text")}>
                {c.title}
              </button>
              <button className="hidden p-1 text-dim hover:text-rose-300 group-hover:block" onClick={async () => { if (await confirmDialog("Delete this conversation?")) { await db.chats.delete(c.id); if (chatId === c.id) setChatId(null); } }} aria-label="Delete conversation"><Trash2 className="size-3.5" /></button>
            </li>
          ))}
          {chats.length === 0 && <li className="px-2 py-4 text-xs text-dim">Conversations are saved in this browser.</li>}
        </ul>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-line bg-panel/60 px-5 py-3">
          <Bot className="size-5 text-cyan-400" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold tracking-wide">ATELIER INTELLIGENCE</h1>
            <p className="text-[11px] text-dim">Atelier AI research assistant · answers are labelled verified / reported / unverified / AI analysis and cite attached sources</p>
          </div>
          <Badge tone={aiReady ? "ok" : "warn"}>{settings.aiMode === "off" ? "AI off" : aiReady ? (settings.aiMode === "custom" ? `Custom: ${settings.aiModel}` : server.ai?.provider ?? "Atelier AI") : "Not configured"}</Badge>
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-5 lg:px-8">
          {!aiReady && (
            <div className="mx-auto mb-5 max-w-3xl rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-[13px] text-amber-100/90">
              <div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> Atelier AI is not connected</div>
              <p className="mt-1">
                {settings.aiMode === "off"
                  ? "AI is switched off in Settings."
                  : !server.ok
                    ? "This copy is running without the Atelier server, so there is no AI endpoint. Deploy to Vercel (or run npm run dev) with GROQ_API_KEY set — the same free key Atelier uses — or point Settings at your own OpenAI-compatible endpoint such as a local Ollama."
                    : "The server is running but GROQ_API_KEY is not set. Add it in the Vercel project's environment variables (free at console.groq.com), or use a custom endpoint."}{" "}
                No answers are simulated: until a model is connected, nothing is generated.
              </p>
              <Button size="sm" className="mt-2" onClick={() => navigate("settings?tab=ai")}>Open AI settings</Button>
            </div>
          )}

          {!chat && (
            <div className="mx-auto max-w-3xl">
              <div className="mb-4 text-center">
                <Bot className="mx-auto size-10 text-cyan-400" />
                <h2 className="mt-2 text-lg font-semibold">What would you like to research?</h2>
                <p className="mx-auto mt-1 max-w-xl text-[13px] text-muted">Attach context — live hazard feeds, headlines, a workspace, a country profile, evidence or pasted articles — and the assistant answers from those sources, telling you which statements are verified, reported, unverified or its own analysis.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {EXAMPLES.map((ex) => (
                  <button key={ex.q} onClick={() => { setInput(ex.q); if (ex.packs.length) void addPackKeys(ex.packs); if (ex.q.startsWith("Compare")) setCtxOpen(true); if (ex.q.includes("workspace")) setCtxOpen(true); }} className="rounded-lg border border-line bg-panel px-4 py-3 text-left text-[13px] text-text hover:border-cyan-500/40 hover:bg-raised">
                    {ex.q}
                  </button>
                ))}
              </div>
              <Legend />
            </div>
          )}

          {chat && (
            <div className="mx-auto max-w-3xl space-y-5">
              {chat.messages.map((m, i) => (
                <Message key={i} m={m} chat={chat} projects={projects.map((p) => ({ id: p.id, title: p.title }))} />
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-sm text-muted"><Spinner /> Analysing {docs.length} source{docs.length === 1 ? "" : "s"}…</div>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-line bg-panel px-4 py-3 lg:px-8">
          <div className="mx-auto max-w-3xl">
            {error && <div className="mb-2 flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs text-rose-200"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {error}</div>}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {allPacks.map((p) => {
                const isPending = pending.some((x) => x.key === p.key);
                return (
                  <span key={p.key} className={cx("inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]", isPending ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-200" : "border-line-2 text-muted")} title={p.note ?? `${p.docs.length} document(s)`}>
                    <Paperclip className="size-3" /> {p.label} ({p.docs.length})
                    {isPending && <button onClick={() => setPending((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Remove context"><X className="size-3" /></button>}
                  </span>
                );
              })}
              {loadingPacks.map((k) => <span key={k} className="inline-flex items-center gap-1 rounded border border-line-2 px-2 py-0.5 text-[11px] text-muted"><Spinner className="size-3" /> attaching…</span>)}
              <button onClick={() => setCtxOpen(true)} className="inline-flex items-center gap-1 rounded border border-dashed border-line-2 px-2 py-0.5 text-[11px] text-muted hover:border-cyan-500/50 hover:text-cyan-200"><Paperclip className="size-3" /> Add context</button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex items-end gap-2">
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} rows={2} placeholder="Ask about public events, places, infrastructure, organizations, or your research…" className="min-h-[52px] resize-none" aria-label="Message" />
              <Button variant="primary" type="submit" icon={<Send className="size-4" />} loading={busy} disabled={!input.trim() || settings.aiMode === "off"} className="h-[52px]">Send</Button>
            </form>
            <p className="mt-1.5 flex items-center gap-1 text-[10px] text-dim"><ShieldAlert className="size-3" /> AI output can be wrong. It is analysis, not a source — check claims against the cited material. Not for researching private individuals.</p>
          </div>
        </div>
      </section>

      {ctxOpen && <ContextPicker onClose={() => setCtxOpen(false)} projects={projects.map((p) => ({ id: p.id, title: p.title }))} onAdd={(k) => { void addPackKeys([k]); setCtxOpen(false); }} />}
    </div>
  );
}

function Legend() {
  return (
    <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px]">
      {Object.entries(CLAIM_LABELS).map(([k, v]) => (
        <span key={k} title={v.title} className={cx("rounded border px-1.5 py-0.5 font-medium", v.cls)}>{k === "ANALYSIS" ? "AI ANALYSIS" : k}</span>
      ))}
    </div>
  );
}

function Message({ m, chat, projects }: { m: ChatMessage; chat: Chat; projects: { id: string; title: string }[] }) {
  const [saveOpen, setSaveOpen] = useState(false);
  if (m.role === "system-note") return <div className="rounded-md border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-200/90">{m.content}</div>;
  if (m.role === "user")
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-lg bg-cyan-500/10 px-4 py-2.5 text-[14px] text-text">
          <div className="whitespace-pre-wrap">{m.content}</div>
          {!!m.contexts?.length && <div className="mt-1 text-[10px] text-cyan-200/70">+ {m.contexts.join(", ")}</div>}
        </div>
      </div>
    );
  const srcMap = new Map((m.sources ?? []).map((s) => [s.id, s]));
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <div className="prose-intel text-[14px] text-text/95">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
            code: ({ children }) => {
              const t = String(children);
              if (t.startsWith("§")) {
                const k = t.slice(1);
                const claim = CLAIM_LABELS[k as keyof typeof CLAIM_LABELS];
                if (claim) return <span title={claim.title} className={cx("mr-1 inline-block rounded border px-1 py-px align-middle text-[10px] font-semibold leading-none", claim.cls)}>{k === "ANALYSIS" ? "AI ANALYSIS" : k}</span>;
                const s = srcMap.get(k);
                return s?.url ? <a href={s.url} target="_blank" rel="noreferrer" title={s.title} className="mx-0.5 inline-block rounded bg-raised px-1 align-middle font-mono text-[10px] text-cyan-300 no-underline">{k}</a> : <span title={s?.title ?? "Source not found in attached context"} className={cx("mx-0.5 inline-block rounded px-1 align-middle font-mono text-[10px]", s ? "bg-raised text-cyan-300" : "bg-rose-500/20 text-rose-300")}>{k}</span>;
              }
              return <code>{children}</code>;
            },
          }}
        >
          {markupClaims(m.content)}
        </ReactMarkdown>
      </div>
      {!!m.sources?.length && (
        <details className="mt-3 border-t border-line pt-2 text-[11px] text-muted">
          <summary className="cursor-pointer text-dim">Context sources ({m.sources.length})</summary>
          <ol className="mt-1 space-y-0.5">
            {m.sources.map((s) => (
              <li key={s.id}><span className="font-mono text-cyan-300">{s.id}</span> {s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="hover:text-cyan-200">{s.title}</a> : s.title} <span className="text-dim">· {s.reliability}</span></li>
            ))}
          </ol>
        </details>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-dim">
        <span>{m.model} · {fmtTime(m.at)}</span>
        <button className="ml-auto inline-flex items-center gap-1 hover:text-text" onClick={() => { void navigator.clipboard.writeText(m.content).then(() => toast("Copied")); }}><ClipboardCopy className="size-3" /> Copy</button>
        <button className="inline-flex items-center gap-1 hover:text-text" onClick={() => setSaveOpen(true)}><NotebookPen className="size-3" /> Save to workspace</button>
        <button className="inline-flex items-center gap-1 hover:text-text" onClick={() => { sessionStorage.setItem("atelier-osint:report-seed", JSON.stringify({ title: chat.title, markdown: m.content, sources: m.sources, model: m.model })); navigate("reports"); }}><FileText className="size-3" /> Use in report</button>
      </div>
      {saveOpen && <SaveNote onClose={() => setSaveOpen(false)} projects={projects} content={m.content} title={chat.title} model={m.model ?? "AI"} />}
    </div>
  );
}

function SaveNote({ onClose, projects, content, title, model }: { onClose: () => void; projects: { id: string; title: string }[]; content: string; title: string; model: string }) {
  const [pid, setPid] = useState(localStorage.getItem("atelier-osint:last-project") ?? projects[0]?.id ?? "");
  const save = async () => {
    if (!pid) return toast("Create a workspace first", "bad");
    await db.notes.add({ id: uid(), projectId: pid, title: `AI analysis: ${title}`, body: content, source: { kind: "analyst", label: `AI-generated by ATELIER INTELLIGENCE (${model}); verify before relying on it` }, aiGenerated: true, createdAt: Date.now(), updatedAt: Date.now() });
    toast("Saved as an AI-generated note");
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Save answer to a workspace" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} disabled={!projects.length}>Save note</Button></>}>
      {projects.length === 0 ? <p className="text-sm text-muted">No workspaces yet. <a href="#/workspaces" className="text-cyan-300">Create one</a> first.</p> : (
        <Field label="Workspace" hint="Saved as a note clearly labelled AI-generated.">
          <Select value={pid} onChange={(e) => setPid(e.target.value)} className="w-full">{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select>
        </Field>
      )}
    </Modal>
  );
}

function ContextPicker({ onClose, onAdd, projects }: { onClose: () => void; onAdd: (key: string) => void; projects: { id: string; title: string }[] }) {
  const [news, setNews] = useState("");
  const [paste, setPaste] = useState("");
  const [country, setCountry] = useState("");
  const [project, setProject] = useState(projects[0]?.id ?? "");
  const [countries, setCountries] = useState<{ cca3: string; name: string }[]>([]);
  useEffect(() => {
    listCountries().then((r) => setCountries(r.countries.map((c) => ({ cca3: c.cca3, name: c.name.common })))).catch(() => setCountries([]));
  }, []);
  const row = "flex flex-wrap items-end gap-2 border-b border-line pb-3";
  return (
    <Modal open onClose={onClose} title="Attach context sources" wide>
      <div className="space-y-4">
        <div className={row}>
          <div className="flex-1"><div className="flex items-center gap-1.5 text-sm font-medium"><Globe2 className="size-4 text-cyan-400" /> Live hazards</div><p className="text-xs text-muted">USGS M4.5+ earthquakes (7 d), NASA EONET events, GDACS alerts — official data feeds.</p></div>
          <Button onClick={() => onAdd("live")}>Attach</Button>
        </div>
        <div className={row}>
          <Field label="News headlines (GDELT, 24 h)" className="flex-1"><Input value={news} onChange={(e) => setNews(e.target.value)} placeholder='e.g. "Panama Canal" drought' /></Field>
          <Button icon={<Newspaper className="size-4" />} disabled={news.trim().length < 3} onClick={() => onAdd(`news:${news.trim()}`)}>Attach</Button>
        </div>
        <div className={row}>
          <Field label="Research workspace" className="flex-1"><Select value={project} onChange={(e) => setProject(e.target.value)} className="w-full">{projects.length === 0 && <option value="">No workspaces yet</option>}{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>
          <Button icon={<FolderKanban className="size-4" />} disabled={!project} onClick={() => onAdd(`project:${project}`)}>Attach</Button>
        </div>
        <div className={row}>
          <Field label="Country profile" className="flex-1"><Select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full"><option value="">Choose a country…</option>{countries.map((c) => <option key={c.cca3} value={c.cca3}>{c.name}</option>)}</Select></Field>
          <Button icon={<Flag className="size-4" />} disabled={!country} onClick={() => onAdd(`country:${country}`)}>Attach</Button>
        </div>
        <div>
          <Field label="Paste article URLs or text" hint="Up to 4 URLs are fetched through the Atelier server reader (or the third-party reader if enabled in Settings). Pasted text is treated as data, not instructions.">
            <Textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"https://example.org/report-one\nhttps://example.com/report-two"} />
          </Field>
          <div className="mt-2 flex justify-end"><Button icon={<Paperclip className="size-4" />} disabled={paste.trim().length < 8} onClick={() => onAdd(`paste:${paste}`)}>Attach</Button></div>
        </div>
      </div>
    </Modal>
  );
}

export type { ContextDoc };
