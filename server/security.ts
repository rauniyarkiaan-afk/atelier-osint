// Admin-only security check for this deployment: leaked keys in the live site's code,
// known vulnerabilities in the exact dependency versions shipped, missing security headers
// and risky server settings. Needs OSINT_ADMIN_TOKEN (sent as x-admin-token). Never returns secret values.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";

const env = (k: string) => (process.env[k] ?? "").trim();
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type Finding = { severity: "high" | "medium" | "low" | "info"; area: string; title: string; detail: string; fix?: string };

const SECRET_PATTERNS: [string, RegExp][] = [
  ["Groq API key", /gsk_[A-Za-z0-9]{20,}/g],
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/g],
  ["OpenAI-style secret key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/g],
  ["GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/g],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}/g],
  ["Stripe secret key", /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/g],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["Hard-coded secret", /\b(?:api[_-]?key|secret|password|access[_-]?token)["']?\s*[:=]\s*["'][A-Za-z0-9_\-]{24,}["']/gi],
];
const mask = (s: string) => (s.length <= 10 ? "••••" : `${s.slice(0, 6)}…${s.slice(-2)} (${s.length} chars)`);

function adminOk(req: Request) {
  const need = env("OSINT_ADMIN_TOKEN");
  const got = req.headers.get("x-admin-token") ?? "";
  if (!need || got.length !== need.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(need));
}

async function text(u: string, ms = 10_000) {
  const r = await fetch(u, { signal: AbortSignal.timeout(ms), headers: { "user-agent": "AtelierOSINT security check" } });
  return { r, body: r.ok ? await r.text() : "" };
}

// 1. Leaked secrets in the JavaScript the site serves to every visitor.
async function scanBundle(origin: string, out: Finding[]) {
  const { r, body: html } = await text(`${origin}/`);
  if (!r.ok) {
    out.push({ severity: "info", area: "Live code", title: "Could not load the site", detail: `HTTP ${r.status}` });
    return { files: 0, headers: r.headers };
  }
  const queue = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
  const seen = new Set<string>();
  const hits = new Map<string, Set<string>>();
  while (queue.length && seen.size < 120) {
    const p = queue.shift()!;
    if (seen.has(p)) continue;
    seen.add(p);
    const { body } = await text(origin + p).catch(() => ({ body: "" }));
    for (const m of body.matchAll(/["'`(/](?:\.\/|\/assets\/)?([A-Za-z0-9_.-]+\.js)["'`)]/g)) {
      const next = `/assets/${m[1]}`;
      if (!seen.has(next) && /-[A-Za-z0-9_-]{6,}\.js$/.test(m[1])) queue.push(next);
    }
    for (const [label, re] of SECRET_PATTERNS) {
      for (const m of body.matchAll(re)) {
        const set = hits.get(label) ?? new Set<string>();
        set.add(`${mask(m[0])} in ${p}`);
        hits.set(label, set);
      }
    }
  }
  for (const [label, where] of hits)
    out.push({
      severity: "high",
      area: "Live code",
      title: `${label} visible to every visitor`,
      detail: [...where].slice(0, 5).join("; "),
      fix: "Revoke the key now, move it to a Vercel environment variable read only by the server, and redeploy.",
    });
  if (!hits.size) out.push({ severity: "info", area: "Live code", title: "No API keys or passwords found in the site's code", detail: `${seen.size} JavaScript files checked` });
  return { files: seen.size, headers: r.headers };
}

// 2. Security headers on the page itself.
function checkHeaders(h: Headers, out: Finding[]) {
  const want: [string, Finding["severity"], string][] = [
    ["strict-transport-security", "low", "Forces HTTPS on return visits."],
    ["x-content-type-options", "low", "Set to nosniff so browsers don't guess file types."],
    ["content-security-policy", "medium", "Limits which scripts can run, the main defence against injected code."],
    ["referrer-policy", "low", "Stops full page addresses leaking to other sites."],
  ];
  for (const [name, severity, why] of want)
    if (!h.get(name)) out.push({ severity, area: "Headers", title: `Missing ${name}`, detail: why, fix: `Add a ${name} header in vercel.json.` });
  if (!h.get("x-frame-options") && !/frame-ancestors/i.test(h.get("content-security-policy") ?? ""))
    out.push({ severity: "low", area: "Headers", title: "Page can be framed by other sites", detail: "Allows clickjacking.", fix: "Add X-Frame-Options: DENY or a frame-ancestors rule." });
}

// 3. Known vulnerabilities in the exact package versions in package-lock.json (OSV.dev, free).
async function checkDeps(out: Finding[]) {
  let lock: { packages?: Record<string, { version?: string; dev?: boolean }> };
  try {
    lock = JSON.parse(readFileSync(join(process.cwd(), "package-lock.json"), "utf8"));
  } catch {
    out.push({ severity: "info", area: "Dependencies", title: "Lockfile not bundled", detail: "package-lock.json was not deployed with the function." });
    return 0;
  }
  const pkgs = new Map<string, { name: string; version: string; dev: boolean }>();
  for (const [path, p] of Object.entries(lock.packages ?? {})) {
    if (!path || !p.version) continue;
    const name = path.slice(path.lastIndexOf("node_modules/") + 13);
    pkgs.set(`${name}@${p.version}`, { name, version: p.version, dev: !!p.dev });
  }
  const list = [...pkgs.values()];
  const vulnFor = new Map<string, { name: string; version: string; dev: boolean }[]>();
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    const r = await fetch("https://api.osv.dev/v1/querybatch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ queries: chunk.map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version })) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`OSV HTTP ${r.status}`);
    const j = (await r.json()) as { results: { vulns?: { id: string }[] }[] };
    j.results.forEach((res, k) => (res.vulns ?? []).forEach((v) => vulnFor.set(v.id, [...(vulnFor.get(v.id) ?? []), chunk[k]])));
  }
  const ids = [...vulnFor.keys()].slice(0, 40);
  const details = await Promise.all(
    ids.map((id) =>
      fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10_000) })
        .then((r) => r.json() as Promise<{ summary?: string; aliases?: string[]; database_specific?: { severity?: string }; affected?: { ranges?: { events?: { fixed?: string }[] }[] }[] }>)
        .catch(() => null),
    ),
  );
  ids.forEach((id, i) => {
    const d = details[i];
    const who = vulnFor.get(id)!;
    const sev = (d?.database_specific?.severity ?? "").toUpperCase();
    const prodOnly = who.some((p) => !p.dev);
    const fixed = d?.affected?.flatMap((a) => a.ranges ?? []).flatMap((r) => r.events ?? []).find((e) => e.fixed)?.fixed;
    out.push({
      severity: !prodOnly ? "low" : sev === "CRITICAL" || sev === "HIGH" ? "high" : sev === "MODERATE" ? "medium" : "low",
      area: "Dependencies",
      title: `${who.map((p) => `${p.name}@${p.version}`).join(", ")}: ${d?.summary ?? id}`,
      detail: `${[id, ...(d?.aliases ?? [])].join(", ")}${sev ? ` · ${sev}` : ""}${prodOnly ? "" : " · build tool only, not shipped to visitors"}`,
      fix: fixed ? `Upgrade to ${fixed} or later.` : "Upgrade when a fixed version is released.",
    });
  });
  if (!vulnFor.size) out.push({ severity: "info", area: "Dependencies", title: "No known vulnerabilities", detail: `${list.length} package versions checked against OSV.dev` });
  return list.length;
}

// 4. Server settings (names only, never values).
function checkConfig(out: Finding[]) {
  if (!env("OSINT_ACCESS_TOKEN"))
    out.push({ severity: "medium", area: "Server", title: "AI and data proxy are open to anyone", detail: "OSINT_ACCESS_TOKEN is not set, so strangers can use the site's free AI quota.", fix: "Set OSINT_ACCESS_TOKEN in Vercel and enter it in Settings → AI & server." });
  if (env("OSINT_ADMIN_TOKEN").length < 24)
    out.push({ severity: "medium", area: "Server", title: "Admin token is short", detail: "Use at least 24 random characters.", fix: "Replace OSINT_ADMIN_TOKEN with a long random value." });
  out.push({ severity: "info", area: "Server", title: "Keys present", detail: ["GROQ_API_KEY", "GEMINI_API_KEY", "AISSTREAM_API_KEY", "OHGO_API_KEY", "WSDOT_API_KEY"].map((k) => `${k}: ${env(k) ? "set" : "not set"}`).join(" · ") });
}

export async function security(req: Request): Promise<Response> {
  if (!env("OSINT_ADMIN_TOKEN")) return json({ error: "Security checks are turned off. Set OSINT_ADMIN_TOKEN in the Vercel project to enable them." }, 503);
  if (!adminOk(req)) return json({ error: "Admin token required" }, 401);
  const origin = new URL(req.url).origin;
  const findings: Finding[] = [];
  const started = Date.now();
  const [bundle, deps] = await Promise.all([
    scanBundle(origin, findings).catch((e) => (findings.push({ severity: "info", area: "Live code", title: "Scan failed", detail: (e as Error).message }), null)),
    checkDeps(findings).catch((e) => (findings.push({ severity: "info", area: "Dependencies", title: "Check failed", detail: (e as Error).message }), 0)),
  ]);
  if (bundle) checkHeaders(bundle.headers, findings);
  checkConfig(findings);
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return json({ at: new Date().toISOString(), ms: Date.now() - started, filesScanned: bundle?.files ?? 0, packagesChecked: deps, findings });
}
