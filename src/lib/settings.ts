// Persistent user settings (localStorage). Keys and API keys never leave this browser
// except when sent to the service they belong to.
import { useSyncExternalStore } from "react";

export type AiMode = "atelier" | "custom" | "off";
export interface Settings {
  aiMode: AiMode;
  /** OpenAI-compatible endpoint for "custom" mode, e.g. http://localhost:11434/v1 (Ollama) or https://api.groq.com/openai/v1 */
  aiBaseUrl: string;
  aiModel: string;
  aiKey: string;
  aiTemperature: number;
  basemap: "dark" | "osm" | "satellite" | "terrain" | "gibs";
  homeView: { lat: number; lon: number; zoom: number };
  quakeFeed: "all_day" | "2.5_day" | "4.5_week" | "significant_month";
  flightProvider: "opensky" | "adsblol";
  firmsKey: string;
  articleReader: boolean; // allow r.jina.ai / server fetch for article text
  units: "metric" | "imperial";
  autoRefreshMin: number; // 0 = off
  defaultLayers: string[];
  /** Sent as x-atelier-token when the deployment sets OSINT_ACCESS_TOKEN. */
  accessToken: string;
}

const DEFAULTS: Settings = {
  aiMode: "atelier",
  aiBaseUrl: "http://localhost:11434/v1",
  aiModel: "llama3.1",
  aiKey: "",
  aiTemperature: 0.2,
  basemap: "dark",
  homeView: { lat: 22, lon: 10, zoom: 2 },
  quakeFeed: "2.5_day",
  flightProvider: "opensky",
  firmsKey: "",
  articleReader: false,
  units: "metric",
  autoRefreshMin: 0,
  defaultLayers: ["quakes", "eonet", "boundaries"],
  accessToken: "",
};

const KEY = "atelier-osint:settings:v1";
let current: Settings = load();
const subs = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}
export function getSettings(): Settings {
  return current;
}
export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage may be full or blocked; settings still apply for this session */
  }
  subs.forEach((s) => s());
}
export function resetSettings() {
  current = { ...DEFAULTS };
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  subs.forEach((s) => s());
}
export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => current,
  );
}

/** Headers for calls to this app's own /api routes. */
export function serverHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return current.accessToken ? { ...extra, "x-atelier-token": current.accessToken } : extra;
}
