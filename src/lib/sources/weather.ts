// Weather: Open-Meteo (global model data), NWS alerts (US), RainViewer radar, NASA GIBS imagery.
import { fetchSource } from "../net";
import type { IntelItem } from "../types";

export const WMO: Record<number, string> = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Depositing rime fog",
  51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle", 56: "Freezing drizzle", 57: "Dense freezing drizzle",
  61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Heavy freezing rain",
  71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Violent showers",
  85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Severe thunderstorm with hail",
};

export interface City { name: string; country: string; iso3: string; pop: number; lat: number; lon: number; capital: boolean }
export interface CityWeather extends City {
  temp: number;
  wind: number;
  windDir: number;
  gusts: number;
  precip: number;
  code: number;
  cloud: number;
  time: string;
}

/** Current conditions for many cities in one request (Open-Meteo accepts coordinate lists). */
export async function getCityWeather(cities: City[]) {
  const chunks: City[][] = [];
  for (let i = 0; i < cities.length; i += 100) chunks.push(cities.slice(i, i + 100));
  const out: CityWeather[] = [];
  let fetchedAt = 0;
  for (const chunk of chunks) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${chunk.map((c) => c.lat).join(",")}&longitude=${chunk.map((c) => c.lon).join(",")}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,weather_code,cloud_cover&timezone=UTC`;
    type One = { current: { time: string; temperature_2m: number; wind_speed_10m: number; wind_direction_10m: number; wind_gusts_10m: number; precipitation: number; weather_code: number; cloud_cover: number } };
    const r = await fetchSource<One | One[]>("openmeteo", url, { ttl: 15 * 60_000 });
    fetchedAt = r.fetchedAt;
    const arr = Array.isArray(r.data) ? r.data : [r.data];
    arr.forEach((d, i) => {
      const c = d.current;
      out.push({ ...chunk[i], temp: c.temperature_2m, wind: c.wind_speed_10m, windDir: c.wind_direction_10m, gusts: c.wind_gusts_10m, precip: c.precipitation, code: c.weather_code, cloud: c.cloud_cover, time: c.time + "Z" });
    });
  }
  return { cities: out, fetchedAt };
}

export function cityWeatherToItem(c: CityWeather): IntelItem {
  return {
    id: `wx-${c.name}-${c.iso3}`,
    layer: "weather",
    name: `${c.name}, ${c.country}`,
    lat: c.lat,
    lon: c.lon,
    description: `${WMO[c.code] ?? "Conditions"} · ${c.temp.toFixed(1)} °C · wind ${c.wind.toFixed(0)} km/h (gusts ${c.gusts.toFixed(0)}) · precipitation ${c.precip} mm in the last hour. Model analysis for this grid cell, not a station reading.`,
    updated: c.time,
    sourceId: "openmeteo",
    sourceName: "Open-Meteo",
    sourceUrl: `https://open-meteo.com/en/docs#latitude=${c.lat}&longitude=${c.lon}`,
    reliability: "model-output",
    freshness: "near-real-time",
    category: "Weather",
    facts: [
      ["Temperature", `${c.temp.toFixed(1)} °C`],
      ["Wind", `${c.wind.toFixed(0)} km/h from ${c.windDir}°`],
      ["Cloud cover", `${c.cloud}%`],
      ["Conditions", WMO[c.code] ?? String(c.code)],
    ],
  };
}

export interface PointForecast {
  hourly: { time: string; temp: number; precip: number; wind: number; prob: number }[];
  daily: { date: string; max: number; min: number; precip: number; code: number; windMax: number }[];
  current: { temp: number; wind: number; code: number; humidity: number; pressure: number; time: string };
  elevation: number;
  fetchedAt: number;
  url: string;
}
export async function getPointForecast(lat: number, lon: number): Promise<PointForecast> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,wind_speed_10m,weather_code,relative_humidity_2m,surface_pressure&hourly=temperature_2m,precipitation,wind_speed_10m,precipitation_probability&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,wind_speed_10m_max&forecast_days=7&timezone=UTC`;
  type R = {
    elevation: number;
    current: { time: string; temperature_2m: number; wind_speed_10m: number; weather_code: number; relative_humidity_2m: number; surface_pressure: number };
    hourly: { time: string[]; temperature_2m: number[]; precipitation: number[]; wind_speed_10m: number[]; precipitation_probability: number[] };
    daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[]; weather_code: number[]; wind_speed_10m_max: number[] };
  };
  const r = await fetchSource<R>("openmeteo", url, { ttl: 15 * 60_000 });
  const d = r.data;
  return {
    elevation: d.elevation,
    current: { temp: d.current.temperature_2m, wind: d.current.wind_speed_10m, code: d.current.weather_code, humidity: d.current.relative_humidity_2m, pressure: d.current.surface_pressure, time: d.current.time + "Z" },
    hourly: d.hourly.time.slice(0, 72).map((t, i) => ({ time: t, temp: d.hourly.temperature_2m[i], precip: d.hourly.precipitation[i], wind: d.hourly.wind_speed_10m[i], prob: d.hourly.precipitation_probability?.[i] ?? 0 })),
    daily: d.daily.time.map((t, i) => ({ date: t, max: d.daily.temperature_2m_max[i], min: d.daily.temperature_2m_min[i], precip: d.daily.precipitation_sum[i], code: d.daily.weather_code[i], windMax: d.daily.wind_speed_10m_max[i] })),
    fetchedAt: r.fetchedAt,
    url,
  };
}

// ---------- NWS alerts (United States only)
export interface NwsAlert {
  id: string;
  event: string;
  headline: string;
  severity: string;
  urgency: string;
  certainty: string;
  areaDesc: string;
  sent: string;
  expires: string;
  sender: string;
  description: string;
  instruction: string;
  geometry: GeoJSON.Geometry | null;
}
export async function getNwsAlerts() {
  const url = "https://api.weather.gov/alerts/active?status=actual&message_type=alert,update";
  type F = { id: string; geometry: GeoJSON.Geometry | null; properties: { event: string; headline: string; severity: string; urgency: string; certainty: string; areaDesc: string; sent: string; expires: string; senderName: string; description: string; instruction: string | null; "@id": string } };
  const r = await fetchSource<{ features: F[]; updated?: string }>("nws", url, { ttl: 3 * 60_000, init: { headers: { accept: "application/geo+json" } } });
  const alerts: NwsAlert[] = r.data.features.map((f) => ({
    id: f.properties["@id"] ?? f.id,
    event: f.properties.event,
    headline: f.properties.headline,
    severity: f.properties.severity,
    urgency: f.properties.urgency,
    certainty: f.properties.certainty,
    areaDesc: f.properties.areaDesc,
    sent: f.properties.sent,
    expires: f.properties.expires,
    sender: f.properties.senderName,
    description: f.properties.description,
    instruction: f.properties.instruction ?? "",
    geometry: f.geometry,
  }));
  return { alerts, fetchedAt: r.fetchedAt, url };
}
const SEV: Record<string, number> = { Extreme: 1, Severe: 0.75, Moderate: 0.5, Minor: 0.25, Unknown: 0.2 };
export function nwsToItem(a: NwsAlert): IntelItem | null {
  if (!a.geometry) return null;
  const pts: number[][] = [];
  const collect = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") pts.push(c as number[]);
    else if (Array.isArray(c)) c.forEach(collect);
  };
  collect((a.geometry as GeoJSON.Polygon).coordinates);
  if (!pts.length) return null;
  const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return {
    id: `nws-${a.id}`,
    layer: "nws",
    name: a.event,
    lat,
    lon,
    description: a.headline || a.description.slice(0, 280),
    eventTime: a.sent,
    updated: a.sent,
    sourceId: "nws",
    sourceName: a.sender || "US National Weather Service",
    sourceUrl: a.id,
    reliability: "official",
    freshness: "live",
    severity: SEV[a.severity] ?? 0.3,
    category: "Weather alert",
    geometry: a.geometry,
    facts: [
      ["Severity", a.severity],
      ["Urgency", a.urgency],
      ["Area", a.areaDesc.slice(0, 120)],
      ["Expires", a.expires],
    ],
  };
}

// ---------- RainViewer radar frames
export async function getRadarTiles() {
  const url = "https://api.rainviewer.com/public/weather-maps.json";
  const r = await fetchSource<{ host: string; radar: { past: { time: number; path: string }[]; nowcast?: { time: number; path: string }[] } }>("rainviewer", url, { ttl: 5 * 60_000 });
  const last = r.data.radar.past[r.data.radar.past.length - 1];
  if (!last) throw new Error("No radar frames available");
  return { url: `${r.data.host}${last.path}/256/{z}/{x}/{y}/4/1_1.png`, time: last.time * 1000, fetchedAt: r.fetchedAt };
}

// ---------- NASA GIBS (daily global imagery; no key)
export function gibsDate(daysAgo = 1) {
  const d = new Date(Date.now() - daysAgo * 86400_000);
  return d.toISOString().slice(0, 10);
}
export const GIBS_LAYERS = {
  truecolor: { id: "VIIRS_NOAA20_CorrectedReflectance_TrueColor", label: "VIIRS NOAA-20 true color (daily)", ext: "jpg", level: 9 },
  modis: { id: "MODIS_Aqua_CorrectedReflectance_TrueColor", label: "MODIS Aqua true color (daily)", ext: "jpg", level: 9 },
  precip: { id: "IMERG_Precipitation_Rate", label: "IMERG precipitation rate", ext: "png", level: 6 },
  lst: { id: "MODIS_Aqua_Land_Surface_Temp_Day", label: "Land surface temperature (day)", ext: "png", level: 7 },
} as const;
export function gibsUrl(layer: keyof typeof GIBS_LAYERS, date = gibsDate(1)) {
  const l = GIBS_LAYERS[layer];
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.id}/default/${date}/GoogleMapsCompatible_Level${l.level}/{z}/{y}/{x}.${l.ext}`;
}
