// AI traffic counter for public DOT camera stills.
// Counts vehicles by type and rates congestion. It never reads licence plates,
// never transcribes text on vehicles and never describes or identifies people.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const hits = new Map<string, number[]>();
function limited(req: Request, max: number, windowMs: number) {
  const ip = (req.headers.get("x-forwarded-for") ?? "anon").split(",")[0].trim();
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  return list.length > max;
}

function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) return ip === "::1" || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith("::ffff:") && privateIp(ip.slice(7));
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function fetchImage(u: URL, hops = 0): Promise<{ bytes: Uint8Array; type: string }> {
  if (hops > 3) throw new Error("Too many redirects");
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http(s) camera images are supported");
  const addrs = await lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error("That address is not reachable");
  const r = await fetch(u, {
    redirect: "manual",
    headers: { "user-agent": "Mozilla/5.0 (AtelierOSINT traffic counter)", accept: "image/*", referer: `${u.protocol}//${u.host}/` },
    signal: AbortSignal.timeout(12_000),
  });
  if (r.status >= 300 && r.status < 400 && r.headers.get("location")) return fetchImage(new URL(r.headers.get("location")!, u), hops + 1);
  if (!r.ok) throw new Error(`Camera image returned HTTP ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length < 200) throw new Error("Camera image is empty (the camera may be offline)");
  if (buf.length > 4_000_000) throw new Error("Camera image is too large");
  let type = (r.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!type.startsWith("image/")) {
    if (buf[0] === 0xff && buf[1] === 0xd8) type = "image/jpeg";
    else if (buf[0] === 0x89 && buf[1] === 0x50) type = "image/png";
    else throw new Error("The camera did not return an image");
  }
  return { bytes: buf, type };
}

const PROMPT = `You are a traffic-counting tool looking at one still frame from a public highway traffic camera.
Count the vehicles you can see and rate congestion. Rules you must follow:
- Never read, transcribe or guess licence plates, or any text, logos or numbers on vehicles.
- Never describe, count individually or identify people. Do not identify any specific vehicle (no make, model, colour of a single car).
- Only give aggregate counts.
Reply with JSON only, in this exact shape:
{"cars":0,"trucks":0,"buses":0,"motorcycles":0,"congestion":"free-flow|moderate|heavy|stopped|unknown","lanesVisible":0,"conditions":"short note on weather, light and road surface","summary":"one sentence on the traffic flow","confidence":"low|medium|high"}
If the image is dark, blurry, a test pattern or the camera is offline, use zeros, congestion "unknown" and say so in summary.`;

const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

export async function vision(req: Request): Promise<Response> {
  if (limited(req, 12, 60_000)) return json({ error: "Too many AI counts from this address. Wait a minute and try again." }, 429);
  const key = env("GROQ_API_KEY");
  if (!key) return json({ error: "AI is not configured on this server. Set GROQ_API_KEY in the Vercel project." }, 503);
  let body: { imageUrl?: string };
  try {
    body = (await req.json()) as { imageUrl?: string };
  } catch {
    return json({ error: "Send JSON with an imageUrl" }, 400);
  }
  let u: URL;
  try {
    u = new URL(String(body.imageUrl ?? ""));
  } catch {
    return json({ error: "imageUrl must be a full http(s) address" }, 400);
  }
  let img: { bytes: Uint8Array; type: string };
  try {
    img = await fetchImage(u);
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
  const dataUrl = `data:${img.type};base64,${Buffer.from(img.bytes).toString("base64")}`;
  const models = env("GROQ_VISION_MODELS", "qwen/qwen3.8-27b,meta-llama/llama-4-scout-17b-16e-instruct").split(",").map((s) => s.trim()).filter(Boolean);
  const errors: string[] = [];
  for (const model of models) {
    try {
      const r = await fetch(`${env("GROQ_BASE_URL", "https://api.groq.com/openai/v1")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_completion_tokens: 600,
          response_format: { type: "json_object" },
          ...(/qwen/i.test(model) ? { reasoning_format: "hidden" } : {}),
          messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }],
        }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!r.ok) {
        errors.push(`${model}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
        continue;
      }
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
      const text = j.choices?.[0]?.message?.content ?? "";
      const m = /\{[\s\S]*\}/.exec(text);
      if (!m) {
        errors.push(`${model}: no JSON in reply`);
        continue;
      }
      const o = JSON.parse(m[0]) as Record<string, unknown>;
      const counts = { cars: n(o.cars), trucks: n(o.trucks), buses: n(o.buses), motorcycles: n(o.motorcycles) };
      const congestion = ["free-flow", "moderate", "heavy", "stopped", "unknown"].includes(String(o.congestion)) ? String(o.congestion) : "unknown";
      return json({
        ...counts,
        total: counts.cars + counts.trucks + counts.buses + counts.motorcycles,
        congestion,
        lanesVisible: n(o.lanesVisible),
        conditions: String(o.conditions ?? "").slice(0, 200),
        summary: String(o.summary ?? "").slice(0, 300),
        confidence: ["low", "medium", "high"].includes(String(o.confidence)) ? String(o.confidence) : "low",
        model: `Groq · ${model}`,
        at: new Date().toISOString(),
      });
    } catch (e) {
      errors.push(`${model}: ${(e as Error).message}`);
    }
  }
  const busy = errors.some((e) => /429|rate|limit/i.test(e));
  return json({ error: busy ? "The free AI allowance is busy. Wait a minute and try again." : `AI count failed. ${errors.slice(-2).join(" | ")}` }, busy ? 429 : 502);
}
