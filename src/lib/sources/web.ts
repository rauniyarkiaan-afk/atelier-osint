// Website research helpers that run directly in the browser against free public services.
import { fetchSource } from "../net";

export function normalizeDomain(input: string) {
  let s = input.trim();
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).hostname;
  } catch {
    /* fall through */
  }
  return s.replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();
}

export interface RdapResult {
  domain: string;
  handle?: string;
  status: string[];
  events: { action: string; date: string }[];
  registrar?: string;
  nameservers: string[];
  dnssec?: boolean;
  url: string;
  fetchedAt: number;
}
export async function rdapDomain(input: string): Promise<RdapResult> {
  const domain = normalizeDomain(input);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) throw new Error("Enter a domain name like example.org");
  const url = `https://rdap.org/domain/${domain}`;
  type Ent = { roles?: string[]; vcardArray?: [string, [string, object, string, string][]]; entities?: Ent[] };
  const r = await fetchSource<{ handle?: string; status?: string[]; events?: { eventAction: string; eventDate: string }[]; entities?: Ent[]; nameservers?: { ldhName: string }[]; secureDNS?: { delegationSigned?: boolean } }>("rdap", url, { ttl: 60 * 60_000 });
  const d = r.data;
  // Only the registrar (an organisation) is extracted. Registrant/admin/tech contacts are deliberately ignored.
  const registrarEnt = d.entities?.find((e) => e.roles?.includes("registrar"));
  const fn = registrarEnt?.vcardArray?.[1]?.find((x) => x[0] === "fn")?.[3];
  return {
    domain,
    handle: d.handle,
    status: d.status ?? [],
    events: (d.events ?? []).map((e) => ({ action: e.eventAction, date: e.eventDate })),
    registrar: fn,
    nameservers: (d.nameservers ?? []).map((n) => n.ldhName.toLowerCase()),
    dnssec: d.secureDNS?.delegationSigned,
    url,
    fetchedAt: r.fetchedAt,
  };
}

export const DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "SOA", "CAA"] as const;
export async function dnsLookup(input: string, type: (typeof DNS_TYPES)[number]) {
  const name = normalizeDomain(input);
  const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`;
  const r = await fetchSource<{ Status: number; Answer?: { name: string; type: number; TTL: number; data: string }[]; Comment?: string }>("dns", url, { ttl: 5 * 60_000 });
  return { name, type, status: r.data.Status, answers: r.data.Answer ?? [], comment: r.data.Comment, fetchedAt: r.fetchedAt, url };
}

export async function waybackClosest(target: string, timestamp?: string) {
  const url = `https://archive.org/wayback/available?url=${encodeURIComponent(target.trim())}${timestamp ? `&timestamp=${timestamp}` : ""}`;
  const r = await fetchSource<{ archived_snapshots?: { closest?: { available: boolean; url: string; timestamp: string; status: string } } }>("wayback", url, { ttl: 30 * 60_000 });
  return { closest: r.data.archived_snapshots?.closest ?? null, fetchedAt: r.fetchedAt };
}
