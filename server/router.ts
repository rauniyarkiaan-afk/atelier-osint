// Server routes (Vercel Functions in production, Vite middleware in development).
// Uses the same free AI keys as the Atelier app: GROQ_API_KEY (required for AI) and GEMINI_API_KEY (optional backup).
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { camerasRoute } from "./cameras.js";
import { vision } from "./vision.js";
import { security } from "./security.js";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

export async function route(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    if (path === "/api/health") return health();
    if (!authorized(req)) return json({ error: "This deployment requires an access token. Add it in Settings → AI & server." }, 401);
    if (path === "/api/intel") return req.method === "POST" ? intel(req) : json(aiStatus());
    if (path === "/api/data") return data(req, url);
    if (path === "/api/ais") return ais(url);
    if (path === "/api/cameras") return camerasRoute(url);
    if (path === "/api/security") return security(req);
    if (path === "/api/vision") return req.method === "POST" ? vision(req) : json({ ok: true, info: "POST { imageUrl } to count vehicles in a public camera still" });
    return json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: (e as Error).message || "Server error" }, 500);
  }
}

// ---------- optional access token (recommended on public deployments so free AI quota isn't spent by strangers)
function authorized(req: Request) {
  const need = env("OSINT_ACCESS_TOKEN");
  if (!need) return true;
  return req.headers.get("x-atelier-token") === need;
}

// ---------- tiny per-IP rate limit (best effort; resets when the function instance recycles)
const hits = new Map<string, number[]>();
function limited(req: Request, bucket: string, max: number, windowMs: number) {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

function aiModels() {
  return env("GROQ_OSINT_MODELS", env("GROQ_BALANCED_MODELS", "openai/gpt-oss-120b,llama-3.3-70b-versatile,openai/gpt-oss-20b,llama-3.1-8b-instant"))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
function aiStatus() {
  const groq = !!env("GROQ_API_KEY");
  const gemini = !!env("GEMINI_API_KEY");
  return {
    configured: groq || gemini,
    provider: groq ? `Groq${gemini ? " + Gemini backup" : ""}` : gemini ? "Gemini" : "none",
    models: [...(groq ? aiModels() : []), ...(gemini ? [env("GEMINI_MODEL", "gemini-2.5-flash-lite")] : [])],
  };
}
function health() {
  return json({
    ai: aiStatus(),
    ais: { configured: !!env("AISSTREAM_API_KEY") },
    tokenRequired: !!env("OSINT_ACCESS_TOKEN"),
    time: new Date().toISOString(),
  });
}

// ---------- AI: OpenAI-compatible chat with model fallback (same approach as Atelier's lib/llm.ts)
type Msg = { role: "system" | "user" | "assistant"; content: string };
function reasoningParams(model: string) {
  if (/llama|gemini/i.test(model)) return {};
  if (/qwen/i.test(model)) return { reasoning_effort: "default", reasoning_format: "hidden" };
  return { reasoning_effort: "low", include_reasoning: false };
}
async function intel(req: Request) {
  if (limited(req, "ai", 20, 60_000)) return json({ error: "Too many AI requests from this address. Wait a minute and try again." }, 429);
  const raw = await req.text();
  if (raw.length > 120_000) return json({ error: "Request too large. Attach fewer or shorter sources." }, 413);
  let body: { messages?: Msg[]; maxTokens?: number; temperature?: number };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const messages = (body.messages ?? []).filter((m) => m && typeof m.content === "string" && ["system", "user", "assistant"].includes(m.role)).slice(-30);
  if (!messages.length) return json({ error: "No messages" }, 400);
  const maxTokens = Math.min(Math.max(body.maxTokens ?? 1800, 200), 4000);
  const temperature = Math.min(Math.max(body.temperature ?? 0.2, 0), 1);

  const attempts: { base: string; key: string; model: string; provider: string }[] = [];
  const groqKey = env("GROQ_API_KEY");
  if (groqKey) for (const m of aiModels()) attempts.push({ base: env("GROQ_BASE_URL", "https://api.groq.com/openai/v1"), key: groqKey, model: m, provider: "Groq" });
  const gemKey = env("GEMINI_API_KEY");
  if (gemKey) attempts.push({ base: env("GEMINI_API_BASE", "https://generativelanguage.googleapis.com/v1beta/openai"), key: gemKey, model: env("GEMINI_MODEL", "gemini-2.5-flash-lite"), provider: "Gemini" });
  if (!attempts.length) return json({ error: "AI is not configured on this server. Set GROQ_API_KEY (free at console.groq.com) in the Vercel project, the same key Atelier uses." }, 503);

  const errors: string[] = [];
  for (const a of attempts) {
    try {
      const r = await fetch(`${a.base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${a.key}` },
        body: JSON.stringify({ model: a.model, messages, max_completion_tokens: maxTokens, temperature, ...reasoningParams(a.model) }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!r.ok) {
        const t = (await r.text()).slice(0, 300);
        errors.push(`${a.model}: HTTP ${r.status} ${t}`);
        if ([400, 401, 403].includes(r.status) && !/model|decommission|not found|context|too large|reasoning/i.test(t)) break; // bad key: stop
        continue;
      }
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
      const text = j.choices?.[0]?.message?.content?.trim();
      if (!text) {
        errors.push(`${a.model}: empty reply`);
        continue;
      }
      return json({ text, model: `${a.provider} · ${a.model}` });
    } catch (e) {
      errors.push(`${a.model}: ${(e as Error).message}`);
    }
  }
  const busy = errors.some((e) => /429|rate|limit/i.test(e));
  return json({ error: busy ? "The free AI allowance is busy right now. Wait about a minute and try again, or attach fewer sources." : `AI request failed. ${errors.slice(-2).join(" | ")}` }, busy ? 429 : 502);
}

// ---------- data proxy: allow-listed public data APIs only (fixes CORS for sources that don't send it)
const ALLOWED = [
  "earthquake.usgs.gov", "eonet.gsfc.nasa.gov", "www.gdacs.org", "gdacs.org", "api.weather.gov", "api.open-meteo.com", "api.rainviewer.com",
  "api.gdeltproject.org", "opensky-network.org", "api.adsb.lol", "overpass-api.de", "nominatim.openstreetmap.org", "restcountries.com",
  "api.worldbank.org", "query.wikidata.org", "en.wikipedia.org", "firms.modaps.eosdis.nasa.gov", "rdap.org", "dns.google", "archive.org",
  "raw.githubusercontent.com", "celestrak.org", "cwwp2.dot.ca.gov",
];
const isAllowed = (host: string) => ALLOWED.includes(host) || /^rdap\.[a-z0-9.-]+$/.test(host) || host.endsWith(".rdap.org");
const UA = "AtelierOSINT/1.0 (+https://github.com/; open-source research platform)";

async function data(req: Request, url: URL) {
  if (limited(req, "data", 120, 60_000)) return json({ error: "Too many requests" }, 429);
  const target = url.searchParams.get("url") ?? "";
  let t: URL;
  try {
    t = new URL(target);
  } catch {
    return json({ error: "Bad url" }, 400);
  }
  if (t.protocol !== "https:" && t.protocol !== "http:") return json({ error: "Only http(s) URLs" }, 400);
  if (url.searchParams.get("mode") === "article") return article(t);
  if (!isAllowed(t.hostname)) return json({ error: `Host not on the data allow-list: ${t.hostname}` }, 403);
  if (t.hostname === "api.gdeltproject.org" && req.method === "GET") return gdelt(t);
  const init: RequestInit = { method: req.method, headers: { "user-agent": UA, accept: req.headers.get("accept") ?? "*/*" }, signal: AbortSignal.timeout(25_000), redirect: "follow" };
  if (req.method === "POST") {
    init.body = await req.text();
    (init.headers as Record<string, string>)["content-type"] = req.headers.get("content-type") ?? "application/json";
  }
  const r = await fetch(t, init);
  const buf = await r.arrayBuffer();
  return new Response(buf, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/octet-stream", "cache-control": "public, max-age=60" } });
}

// GDELT allows one request per 5 seconds per address, and Vercel functions share addresses, so space requests out,
// retry when GDELT says to slow down, and keep answers for 10 minutes (memory and CDN).
const gdeltCache = new Map<string, { at: number; body: string; type: string }>();
let gdeltLast = 0;
async function gdelt(t: URL) {
  const key = t.toString();
  const hit = gdeltCache.get(key);
  const cached = (h: { body: string; type: string }) => new Response(h.body, { headers: { "content-type": h.type, "cache-control": "public, s-maxage=600, max-age=300" } });
  if (hit && Date.now() - hit.at < 10 * 60_000) return cached(hit);
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = gdeltLast + 5_500 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    gdeltLast = Date.now();
    const r = await fetch(t, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20_000) });
    const body = await r.text();
    if (r.status === 429 || /limit requests/i.test(body.slice(0, 300))) continue;
    const type = r.headers.get("content-type") ?? "application/json";
    if (!r.ok) return new Response(body, { status: r.status, headers: { "content-type": type, "cache-control": "no-store" } });
    const entry = { at: Date.now(), body, type };
    gdeltCache.set(key, entry);
    if (gdeltCache.size > 200) gdeltCache.delete(gdeltCache.keys().next().value as string);
    return cached(entry);
  }
  if (hit) return cached(hit);
  return json({ error: "GDELT is limiting requests right now. Try again in a minute." }, 429);
}

// ---------- article reader with SSRF protection
function privateIp(ip: string) {
  if (isIP(ip) === 6) return /^(::1|fc|fd|fe80|::ffff:(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(ip) || ip === "::";
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
async function safeFetch(u: URL, hops = 0): Promise<Response> {
  if (hops > 3) throw new Error("Too many redirects");
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http(s)");
  const addrs = await lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error("That address is not reachable from the reader");
  const r = await fetch(u, { redirect: "manual", headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,text/plain" }, signal: AbortSignal.timeout(15_000) });
  if (r.status >= 300 && r.status < 400 && r.headers.get("location")) return safeFetch(new URL(r.headers.get("location")!, u), hops + 1);
  return r;
}
async function article(t: URL) {
  try {
    const r = await safeFetch(t);
    if (!r.ok) return json({ error: `The site answered HTTP ${r.status}` }, 502);
    const ct = r.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|xhtml/.test(ct)) return json({ error: `Not a web page (${ct})` }, 415);
    const reader = r.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      chunks.push(value);
      if (size > 3_000_000) break;
    }
    const html = new TextDecoder().decode(Buffer.concat(chunks));
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
    const published = /<meta[^>]+(?:property|name)=["'](?:article:published_time|date|dc\.date)["'][^>]+content=["']([^"']+)/i.exec(html)?.[1];
    const body = html
      .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|h[1-6]|li|blockquote|div)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter((l) => l.length > 40)
      .join("\n");
    return json({ title: decode(title), published, text: `${decode(title)}\n\n${body}`.slice(0, 40_000), url: t.toString() });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
}
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

// ---------- AIS snapshot: opens AISStream for a few seconds, returns Class A vessels in the box
async function ais(url: URL) {
  const key = env("AISSTREAM_API_KEY");
  if (!key) return json({ error: "AIS is not configured on this server. Get a free key at aisstream.io and set AISSTREAM_API_KEY in the Vercel project." }, 503);
  const [w, s, e, n] = ["w", "s", "e", "n"].map((k) => Number(url.searchParams.get(k)));
  if (![w, s, e, n].every(Number.isFinite)) return json({ error: "Bounding box required" }, 400);
  if (n - s > 25 || e - w > 40) return json({ error: "Zoom in further: AIS snapshots are limited to about 25° × 40° per request." }, 400);
  if (typeof WebSocket === "undefined") return json({ error: "This server runtime has no WebSocket support (needs Node 22+)." }, 500);
  const seconds = Math.min(Number(env("AIS_SNAPSHOT_SECONDS", "12")), 25);
  type V = { mmsi: number; name: string; lat: number; lon: number; sog: number | null; cog: number | null; heading: number | null; navStatus: number | null; shipType: number | null; destination: string | null; time: string };
  const vessels = new Map<number, V>();
  const statics = new Map<number, { type: number; destination: string; name: string }>();
  let messages = 0;
  let error = "";
  await new Promise<void>((resolve) => {
    const ws = new WebSocket("wss://stream.aisstream.io/v0/stream");
    const done = () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      resolve();
    };
    const timer = setTimeout(done, seconds * 1000);
    ws.onopen = () => ws.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[s, w], [n, e]]], FilterMessageTypes: ["PositionReport", "ShipStaticData"] }));
    ws.onerror = () => {
      error = "Could not connect to AISStream.";
      clearTimeout(timer);
      done();
    };
    ws.onmessage = async (ev) => {
      messages++;
      try {
        const text = typeof ev.data === "string" ? ev.data : await (ev.data as Blob).text();
        const m = JSON.parse(text);
        if (m.error) {
          error = `AISStream: ${m.error}`;
          clearTimeout(timer);
          return done();
        }
        const meta = m.MetaData ?? {};
        if (m.MessageType === "PositionReport") {
          const p = m.Message.PositionReport;
          vessels.set(meta.MMSI, { mmsi: meta.MMSI, name: String(meta.ShipName ?? "").trim(), lat: p.Latitude, lon: p.Longitude, sog: p.Sog ?? null, cog: p.Cog ?? null, heading: p.TrueHeading === 511 ? null : p.TrueHeading, navStatus: p.NavigationalStatus ?? null, shipType: null, destination: null, time: String(meta.time_utc ?? new Date().toISOString()) });
        } else if (m.MessageType === "ShipStaticData") {
          const sd = m.Message.ShipStaticData;
          statics.set(meta.MMSI, { type: sd.Type, destination: String(sd.Destination ?? "").trim(), name: String(sd.Name ?? "").trim() });
        }
        if (vessels.size >= 1500) {
          clearTimeout(timer);
          done();
        }
      } catch {
        /* ignore malformed */
      }
    };
  });
  if (error && !vessels.size) return json({ error }, 502);
  let hidden = 0;
  const out: V[] = [];
  for (const v of vessels.values()) {
    const st = statics.get(v.mmsi);
    if (st) {
      v.shipType = st.type;
      v.destination = st.destination || null;
      v.name ||= st.name;
    }
    // Privacy: sailing (36) and pleasure craft (37) are private individuals; never returned.
    if (v.shipType === 36 || v.shipType === 37) {
      hidden++;
      continue;
    }
    out.push(v);
  }
  return json({ vessels: out, hidden, seconds, messages, collectedAt: Date.now() });
}
