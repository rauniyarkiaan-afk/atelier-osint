// News: GDELT DOC 2.0 (articles + volume timeline) and GEO 2.0 (places mentioned in coverage).
import { fetchSource, hostOf } from "../net";
import { serverHeaders } from "../settings";
import type { IntelItem } from "../types";

export interface Article {
  url: string;
  title: string;
  seendate: string; // YYYYMMDDTHHMMSSZ
  domain: string;
  language: string;
  sourcecountry: string;
  socialimage?: string;
}
export function gdeltDate(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : Date.parse(s);
}

export const NEWS_CATEGORIES: { id: string; label: string; query: string }[] = [
  { id: "world", label: "World / diplomacy", query: "(diplomacy OR summit OR \"foreign minister\" OR treaty OR sanctions OR \"united nations\")" },
  { id: "disasters", label: "Natural disasters", query: "(earthquake OR flood OR wildfire OR hurricane OR typhoon OR cyclone OR volcano OR tsunami)" },
  { id: "politics", label: "Elections & politics", query: "(election OR parliament OR referendum OR \"prime minister\" OR president OR coalition)" },
  { id: "conflict", label: "Security & conflict", query: "(ceasefire OR \"armed conflict\" OR peacekeeping OR airstrike OR insurgency OR \"security forces\")" },
  { id: "economy", label: "Economy & trade", query: "(tariff OR \"trade deal\" OR inflation OR \"central bank\" OR exports OR recession)" },
  { id: "transport", label: "Transport disruption", query: "(\"flights cancelled\" OR \"port closure\" OR \"rail strike\" OR \"airport closed\" OR \"shipping disruption\" OR \"canal\")" },
  { id: "infrastructure", label: "Infrastructure & energy", query: "(\"power outage\" OR blackout OR pipeline OR \"power plant\" OR \"bridge collapse\" OR grid)" },
  { id: "health", label: "Public health", query: "(outbreak OR epidemic OR \"health ministry\" OR WHO OR vaccination)" },
  { id: "climate", label: "Climate & environment", query: "(climate OR emissions OR heatwave OR drought OR deforestation)" },
  { id: "cyber", label: "Cyber & technology", query: "(cyberattack OR ransomware OR \"data breach\" OR outage OR \"artificial intelligence\")" },
];

export interface NewsQuery {
  query: string;
  timespan?: string; // 15min, 1h, 24h, 3d, 1w
  max?: number;
  sourcecountry?: string; // FIPS-ish country names used by GDELT, e.g. "US", "UK"
  language?: string; // e.g. "english"
  domain?: string;
  sort?: "datedesc" | "hybridrel" | "tonedesc" | "toneasc";
}
function buildQuery(q: NewsQuery) {
  let s = q.query.trim();
  if (q.language) s += ` sourcelang:${q.language}`;
  if (q.sourcecountry) s += ` sourcecountry:${q.sourcecountry}`;
  if (q.domain) s += ` domainis:${q.domain}`;
  return s;
}

export async function searchNews(q: NewsQuery) {
  const query = buildQuery(q);
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=artlist&format=json&maxrecords=${q.max ?? 75}&sort=${q.sort ?? "datedesc"}&timespan=${q.timespan ?? "24h"}`;
  // GDELT replies with plain text (not JSON) for bad queries, so read text and parse carefully.
  const r = await fetchSource<string>("gdelt", url, { as: "text", ttl: 10 * 60_000, timeout: 25_000 });
  let articles: Article[] = [];
  const text = r.data.trim();
  if (text.startsWith("{")) {
    try {
      articles = (JSON.parse(text).articles ?? []) as Article[];
    } catch {
      throw new Error("GDELT returned malformed JSON");
    }
  } else if (text) {
    throw new Error(`GDELT: ${text.slice(0, 200)}`);
  }
  // De-duplicate syndicated copies by title.
  const seen = new Set<string>();
  articles = articles.filter((a) => {
    const k = a.title.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { articles, query, fetchedAt: r.fetchedAt, url };
}

export async function newsTimeline(q: NewsQuery) {
  const query = buildQuery(q);
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=timelinevolraw&format=json&timespan=${q.timespan ?? "3d"}`;
  const r = await fetchSource<string>("gdelt", url, { as: "text", ttl: 10 * 60_000, timeout: 25_000 });
  const text = r.data.trim();
  if (!text.startsWith("{")) throw new Error(`GDELT: ${text.slice(0, 200) || "empty response"}`);
  const j = JSON.parse(text) as { timeline?: { series: string; data: { date: string; value: number; norm?: number }[] }[] };
  const series = j.timeline?.[0]?.data ?? [];
  return { points: series.map((p) => ({ t: gdeltDate(p.date), value: p.value, norm: p.norm ?? 0 })), query, fetchedAt: r.fetchedAt, url };
}

export async function newsGeo(query: string, timespan = "24h") {
  const url = `https://api.gdeltproject.org/api/v2/geo/geo?query=${encodeURIComponent(query)}&format=GeoJSON&timespan=${timespan}&maxpoints=250`;
  const r = await fetchSource<string>("gdeltgeo", url, { as: "text", ttl: 15 * 60_000, timeout: 30_000 });
  const text = r.data.trim();
  if (!text.startsWith("{")) throw new Error(`GDELT GEO: ${text.slice(0, 200) || "empty response"}`);
  const g = JSON.parse(text) as { features: { geometry: { coordinates: [number, number] }; properties: { name: string; count: number; html?: string; shareimage?: string } }[] };
  const max = Math.max(1, ...g.features.map((f) => f.properties.count));
  const items: IntelItem[] = g.features.map((f, i) => {
    const links: { label: string; url: string }[] = [];
    if (f.properties.html && typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(f.properties.html, "text/html");
      doc.querySelectorAll("a[href]").forEach((a) => {
        const href = a.getAttribute("href") ?? "";
        if (/^https?:\/\//.test(href) && links.length < 8) links.push({ label: (a.textContent || hostOf(href)).trim().slice(0, 110), url: href });
      });
    }
    return {
      id: `geo-${i}-${f.properties.name}`,
      layer: "newsgeo",
      name: f.properties.name,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      description: `${f.properties.count} article${f.properties.count === 1 ? "" : "s"} in the last ${timespan} mention this place in connection with "${query}". Places are geocoded automatically from article text: a mention is not confirmation of where an event happened.`,
      updated: r.fetchedAt,
      sourceId: "gdeltgeo",
      sourceName: "GDELT GEO 2.0",
      sourceUrl: url,
      reliability: "news-report",
      freshness: "near-real-time",
      severity: f.properties.count / max,
      category: "News mentions",
      related: links,
      facts: [["Matching articles", String(f.properties.count)], ["Query", query]],
    };
  });
  return { items, fetchedAt: r.fetchedAt, url };
}

/** Article text for comparison/summaries. Uses the server proxy when available, otherwise the optional r.jina.ai reader. */
export async function fetchArticleText(url: string, allowThirdParty: boolean): Promise<{ text: string; via: string }> {
  try {
    const r = await fetch(`/api/data?mode=article&url=${encodeURIComponent(url)}`, { headers: serverHeaders() });
    if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) {
      const j = (await r.json()) as { text?: string; error?: string };
      if (j.text) return { text: j.text, via: "Atelier server reader" };
      if (j.error) throw new Error(j.error);
    }
  } catch (e) {
    if (!allowThirdParty) throw e;
  }
  if (!allowThirdParty) throw new Error("Article reader needs the Atelier server (deployed) or the third-party reader enabled in Settings.");
  const r = await fetch(`https://r.jina.ai/${url}`, { headers: { accept: "text/plain" } });
  if (!r.ok) throw new Error(`Reader returned HTTP ${r.status}`);
  return { text: (await r.text()).slice(0, 40_000), via: "r.jina.ai (third-party reader)" };
}
