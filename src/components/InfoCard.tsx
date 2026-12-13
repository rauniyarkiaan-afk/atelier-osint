import { Archive, Bot, MapPin, Share2, X } from "lucide-react";
import { RELIABILITY_LABEL, type IntelItem } from "../lib/types";
import { SOURCES, ago, fmtTime } from "../lib/net";
import { Badge, Button, ExtLink, FreshnessBadge, KV, toast } from "./ui";
import { openSaveEvidence } from "./SaveEvidence";
import { db, uid, type NodeType } from "../lib/db";
import { navigate } from "../lib/hooks";

const nodeTypeFor = (i: IntelItem): NodeType =>
  i.layer === "airports" || i.layer === "ports" || i.layer === "infra" ? "infrastructure" : i.layer === "newsgeo" ? "news" : i.layer === "countries" ? "country" : i.layer === "weather" ? "location" : "event";

/** Opens the assistant with a question and context packs pre-attached.
 *  Pack keys: "live", "country:ISO3", "project:<id>", "news:<query>", "paste:<text or urls>", "evidence:<id,id>". */
export function seedAssistant(question: string, item?: IntelItem, packs: string[] = []) {
  sessionStorage.setItem("atelier-osint:assistant-seed", JSON.stringify({ question, item, packs }));
  navigate("assistant");
}

/** The information card shown for every map marker: name, location, description, times, source, reliability, related links. */
export function InfoCard({ item, onClose, className }: { item: IntelItem; onClose?: () => void; className?: string }) {
  const rel = RELIABILITY_LABEL[item.reliability];
  const src = SOURCES[item.sourceId];
  const addToGraph = async () => {
    const lastProject = localStorage.getItem("atelier-osint:last-project") ?? undefined;
    await db.nodes.add({
      id: uid(),
      projectId: lastProject || undefined,
      label: item.name.slice(0, 80),
      type: nodeTypeFor(item),
      notes: `${item.description ?? ""}\nLocation: ${item.lat.toFixed(4)}, ${item.lon.toFixed(4)}`,
      source: { kind: "url", label: item.sourceName, url: item.sourceUrl, accessedAt: Date.now() },
      createdAt: Date.now(),
    });
    toast("Added to the relationship graph");
  };
  return (
    <div className={"flex max-h-full flex-col overflow-hidden rounded-lg border border-line-2 bg-panel/97 shadow-2xl backdrop-blur " + (className ?? "")}>
      <div className="flex items-start gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wide text-cyan-400/80">{item.category ?? item.layer}</div>
          <h3 className="mt-0.5 text-[15px] font-semibold leading-snug text-text">{item.name}</h3>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Badge tone={rel.tone} title={rel.explain}>
              {rel.label}
            </Badge>
            <FreshnessBadge f={item.freshness} />
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-raised hover:text-text" aria-label="Close card">
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
        {item.description && <p className="leading-relaxed text-text/90">{item.description}</p>}
        <KV
          rows={[
            [
              "Location",
              <span className="inline-flex items-center gap-1 font-mono text-xs">
                <MapPin className="size-3" /> {item.lat.toFixed(4)}, {item.lon.toFixed(4)}
              </span>,
            ],
            ...(item.eventTime ? ([["Event time", <span title={String(item.eventTime)}>{fmtTime(item.eventTime)}</span>]] as [string, React.ReactNode][]) : []),
            ["Last updated", item.updated ? <span title={fmtTime(item.updated)}>{`${fmtTime(item.updated)} (${ago(item.updated)})`}</span> : item.freshness === "static-snapshot" ? "Static dataset (see Settings → Data sources)" : "Not provided by source"],
            ...(item.facts ?? []),
          ]}
        />
        <div className="rounded-md border border-line bg-panel-2 px-3 py-2">
          <div className="text-[11px] font-medium uppercase tracking-wide text-dim">Original source</div>
          <div className="mt-1 text-text">{item.sourceName}</div>
          {item.sourceUrl && (
            <ExtLink href={item.sourceUrl} className="mt-0.5 break-all text-xs">
              {item.sourceUrl.length > 70 ? item.sourceUrl.slice(0, 70) + "…" : item.sourceUrl}
            </ExtLink>
          )}
          <div className="mt-1.5 text-[11px] leading-relaxed text-dim">
            Reliability: {rel.explain} {src?.note}
          </div>
        </div>
        {!!item.related?.length && (
          <div>
            <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-dim">Related information</div>
            <ul className="space-y-1">
              {item.related.map((r, i) => (
                <li key={i}>
                  {r.url.startsWith("#") ? (
                    <a href={r.url} className="text-xs text-cyan-300 hover:underline">
                      {r.label} →
                    </a>
                  ) : (
                    <ExtLink href={r.url} className="text-xs">
                      {r.label}
                    </ExtLink>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2.5">
        <Button
          size="sm"
          icon={<Archive className="size-3.5" />}
          onClick={() =>
            openSaveEvidence({
              title: item.name,
              kind: "reference",
              source: item.sourceName,
              url: item.sourceUrl,
              description: `${item.description ?? ""}\n\nLocation: ${item.lat.toFixed(4)}, ${item.lon.toFixed(4)}. ${item.eventTime ? `Event time: ${fmtTime(item.eventTime)}. ` : ""}Retrieved via ATELIER OSINT (${item.sourceName}).`,
              eventDate: item.eventTime ? new Date(typeof item.eventTime === "number" ? item.eventTime : Date.parse(item.eventTime)).toISOString().slice(0, 10) : undefined,
              verification: item.reliability === "official" ? "verified" : "unverified",
              lat: item.lat,
              lon: item.lon,
              tags: [item.category ?? item.layer],
            })
          }
        >
          Save evidence
        </Button>
        <Button size="sm" icon={<Share2 className="size-3.5" />} onClick={addToGraph}>
          Add to graph
        </Button>
        <Button size="sm" icon={<Bot className="size-3.5" />} onClick={() => seedAssistant(`Explain this and what public sources say about it: ${item.name}`, item)}>
          Ask AI
        </Button>
      </div>
    </div>
  );
}
