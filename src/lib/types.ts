import type { Freshness } from "./net";

/** One clickable thing on a map or in a list. Every item says where it came from and how fresh it is. */
export interface IntelItem {
  id: string;
  layer: string;
  name: string;
  lat: number;
  lon: number;
  description?: string;
  /** When the source last updated this item (ms or ISO). */
  updated?: number | string;
  /** When the event happened, if different from updated. */
  eventTime?: number | string;
  sourceId: string;
  sourceName: string;
  sourceUrl?: string;
  reliability: "official" | "authoritative-dataset" | "news-report" | "community" | "model-output" | "user";
  freshness: Freshness;
  severity?: number; // 0..1 for styling
  category?: string;
  related?: { label: string; url: string }[];
  facts?: [string, string][];
  geometry?: GeoJSON.Geometry;
  /** Public camera feed attached to this item (traffic cameras). */
  camera?: CameraRef;
  /** Heading in degrees for directional glyphs (aircraft, vessels). */
  heading?: number;
  /** Index into the satellite tracker (for drawing ground tracks). */
  satIndex?: number;
}

export interface CameraRef {
  src: string;
  id: string;
  /** Known snapshot URL (Caltrans); 511 sources load theirs on demand. */
  snapshot?: string;
  /** Public HLS stream, when the agency publishes one. */
  hls?: string;
  refreshSec?: number;
  page?: string;
}

export const RELIABILITY_LABEL: Record<IntelItem["reliability"], { label: string; tone: "ok" | "info" | "warn" | "muted"; explain: string }> = {
  official: { label: "Official source", tone: "ok", explain: "Published by a government or intergovernmental agency responsible for this data." },
  "authoritative-dataset": { label: "Reference dataset", tone: "ok", explain: "Curated open dataset; static snapshot, not live." },
  "news-report": { label: "News report", tone: "warn", explain: "Reported by media and indexed automatically. Not independently verified." },
  community: { label: "Community data", tone: "info", explain: "Crowdsourced or volunteer-maintained data. Usually accurate, coverage varies." },
  "model-output": { label: "Model output", tone: "info", explain: "Computed by a weather or analysis model, not directly observed." },
  user: { label: "Your research", tone: "muted", explain: "Added by you in this browser." },
};
