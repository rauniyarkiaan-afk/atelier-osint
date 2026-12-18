// Public DOT traffic cameras for states that don't run the Iteris 511 platform.
// Each adapter reads the agency's own public camera list and returns compact rows:
//   [id, lat, lon, name, place, road, direction, snapshotUrl, hlsUrl, refreshMinutes]
// Only published snapshots and streams are used. No image analysis, recognition or plate reading happens here.

export type CamRow = [string, number, number, string, string, string, string, string, string, number];

const UA = "Mozilla/5.0 (compatible; AtelierOSINT/1.0; public traffic camera directory)";
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const s = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
const okUrl = (u: string) => /^https?:\/\//i.test(u) && !/token=/i.test(u);
const https = (u: string) => (u.startsWith("http://") ? "https://" + u.slice(7) : u);

function row(id: unknown, lat: unknown, lon: unknown, name: unknown, opts: { place?: unknown; road?: unknown; dir?: unknown; snap?: unknown; hls?: unknown; refresh?: number } = {}): CamRow | null {
  const la = num(lat);
  const lo = num(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || (la === 0 && lo === 0) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  const snap = s(opts.snap);
  const hls = s(opts.hls);
  return [s(id) || `${r5(la)},${r5(lo)}`, r5(la), r5(lo), s(name) || "Traffic camera", s(opts.place), s(opts.road), s(opts.dir), okUrl(snap) ? snap : "", okUrl(hls) ? hls : "", opts.refresh ?? 2];
}
const keep = (rows: (CamRow | null)[]) => rows.filter((x): x is CamRow => !!x);

async function getText(url: string, headers: Record<string, string> = {}, init: RequestInit = {}, timeout = 30_000) {
  const r = await fetch(url, { ...init, headers: { "user-agent": UA, accept: "application/json,text/javascript,*/*;q=0.8", ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
async function getJson<T = any>(url: string, headers: Record<string, string> = {}, init: RequestInit = {}, timeout = 30_000): Promise<T> {
  const t = await getText(url, headers, init, timeout);
  try {
    return JSON.parse(t) as T;
  } catch {
    throw new Error("Agency returned something that isn't JSON");
  }
}

// ---------- Castle Rock "511" GraphQL platform (MN, IA, NE, IN, KS, MA). The platform only accepts its own website's query text.
const MAP_QUERY =
  "query MapFeatures($input: MapFeaturesArgs!, $plowType: String) { mapFeaturesQuery(input: $input) { " +
  "mapFeatures { bbox title tooltip uri features { id geometry properties type } ... on Cluster { maxZoom } " +
  "... on Sign { signDisplayType } ... on Event { priority } __typename ... on Camera { active views(limit: " +
  "5) { uri ... on CameraView { url } category } } ... on Plow { views(limit: 5, plowType: $plowType) { uri " +
  "... on PlowCameraView { url } category } } } error { message type } } }";
async function graphql511(host: string): Promise<CamRow[]> {
  const body = JSON.stringify({
    query: MAP_QUERY,
    variables: { input: { north: 85, south: -85, east: 180, west: -180, zoom: 14, layerSlugs: ["normalCameras"], nonClusterableUris: ["dashboard"] }, plowType: "plowCameras" },
  });
  const j = await getJson<{ data?: { mapFeaturesQuery?: { mapFeatures?: any[] } } }>(`https://${host}/api/graphql`, { "content-type": "application/json", origin: `https://${host}` }, { method: "POST", body }, 40_000);
  const feats = j.data?.mapFeaturesQuery?.mapFeatures ?? [];
  return keep(
    feats
      .filter((f) => f.__typename === "Camera" && Array.isArray(f.bbox))
      .map((f) => {
        const views: { url?: string; category?: string }[] = f.views ?? [];
        const urls = views.map((v) => s(v.url)).filter((u) => u.startsWith("http"));
        const hls = urls.find((u) => /\.m3u8/i.test(u)) ?? "";
        const snap = urls.find((u) => !/\.m3u8/i.test(u)) ?? "";
        return row(f.uri, f.bbox[1], f.bbox[0], f.title, { snap, hls });
      }),
  );
}

// ---------- CARS 511x (Colorado, New York)
async function cars511x(agency: string): Promise<CamRow[]> {
  const j = await getJson<{ features?: any[] }>(`https://api-511x-${agency}.carsprogram.org/cameras/map-features`, {}, {}, 40_000);
  return keep(
    (j.features ?? []).map((f) => {
      const p = f.properties ?? {};
      const [lon, lat] = f.geometry?.coordinates ?? [];
      const views: any[] = p.views ?? [];
      const hls = s(views.find((v) => v.type === "WMP")?.url);
      const snap = s(views.map((v) => v.videoPreviewUrl || (v.type === "WMP" ? "" : v.url)).find((u) => !!u));
      return row(p.id ?? f.id, lat, lon, p.name ?? p.title ?? p.description, { road: p.route ?? p.roadName, snap, hls, refresh: 1 });
    }),
  );
}

// ---------- Iteris ATIS CDN GeoJSON (South Carolina, South Dakota)
async function iterisGeojson(state: "sc" | "sd"): Promise<CamRow[]> {
  const referer = state === "sc" ? "https://www.511sc.org/" : "https://www.sd511.org/";
  const j = await getJson<{ features?: any[] }>(`https://${state}.cdn.iteris-atis.com/geojson/icons/metadata/icons.cameras.geojson`, { referer });
  const out: (CamRow | null)[] = [];
  for (const f of j.features ?? []) {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [];
    if (state === "sc") {
      out.push(row(p.id ?? f.id, lat, lon, p.description ?? p.name, { road: p.route, dir: p.direction, place: p.jurisdiction, snap: p.image_url, hls: p.https_url }));
    } else {
      const lenses: any[] = p.cameras ?? [];
      const img = s(lenses.map((c) => s(c.image)).find((u) => u && !/unavailable/i.test(u)));
      out.push(row(p.id ?? f.id, lat, lon, p.name ?? p.description, { road: p.route, snap: img, refresh: 5 }));
    }
  }
  return keep(out);
}

// ---------- One adapter per remaining state
async function alabama() {
  const cams = await getJson<any[]>("https://api.algotraffic.com/v4.0/Cameras");
  return keep(
    cams.map((c) => {
      const loc = c.location ?? {};
      const road = s(loc.displayRouteDesignator);
      const cross = s(loc.displayCrossStreet);
      // Alabama's video is DRM-protected, so only the snapshot is used.
      return row(c.id, loc.latitude, loc.longitude, road && cross ? `${road} at ${cross}` : road || cross || loc.city, { place: loc.city, road, snap: c.snapshotImageUrl, refresh: 10 });
    }),
  );
}
async function arkansas() {
  const j = await getJson<{ features?: any[] }>("https://layers.idrivearkansas.com/cameras.geojson", { referer: "https://www.idrivearkansas.com/" });
  return keep(
    (j.features ?? []).map((f) => {
      const p = f.properties ?? {};
      const [lon, lat] = f.geometry?.coordinates ?? [];
      return row(p.id, lat, lon, p.name, { road: `${s(p.route_type_abbr ?? p.route_type)} ${s(p.route)}`, dir: p.direction_name, snap: p.id != null ? `https://layers.idrivearkansas.com/cameras/${p.id}.jpg` : "" });
    }),
  );
}
async function delaware() {
  const j = await getJson<{ videoCameras?: any[] }>("https://tmc.deldot.gov/json/videocamera.json?id=4yte", { referer: "https://deldot.gov/" });
  return keep((j.videoCameras ?? []).filter((c) => c.enabled && c.status === "Active").map((c) => row(c.id, c.lat, c.lon, c.title, { place: c.county, hls: c.urls?.m3u8s })));
}
async function kentucky() {
  const q = new URLSearchParams({ where: "1=1", outFields: "*", returnGeometry: "true", outSR: "4326", f: "json" });
  const j = await getJson<{ features?: any[] }>(`https://services2.arcgis.com/CcI36Pduqd0OR4W9/arcgis/rest/services/trafficCamerasCur_Prd/FeatureServer/0/query?${q}`);
  return keep(
    (j.features ?? []).map((f, i) => {
      const a = f.attributes ?? {};
      return row(a.OBJECTID ?? a.id ?? i, a.latitude ?? f.geometry?.y, a.longitude ?? f.geometry?.x, a.description ?? a.name, { road: a.highway, place: a.county, snap: https(s(a.snapshot)) });
    }),
  );
}
async function maryland() {
  const j = await getJson<any>("https://chartexp1.sha.maryland.gov/CHARTExportClientService/getCameraMapDataJSON.do");
  const list: any[] = Array.isArray(j) ? j : (j.data ?? []);
  return keep(list.map((c) => row(c.id, c.lat, c.lon, c.description ?? c.name, { road: c.routePrefix ? `${s(c.routePrefix)} ${s(c.routeNumber)}` : "", hls: c.cctvIp && c.id ? `https://${s(c.cctvIp)}/rtplive/${s(c.id)}/playlist.m3u8` : "" })));
}
async function missouri() {
  const rows = await getJson<any[]>("https://traveler.modot.org/timconfig/feed/desktop/StreamingCams2.json", { referer: "https://traveler.modot.org/" });
  return keep(rows.map((c, i) => row(`mo${i}`, c.y, c.x, c.location, { hls: c.html })));
}
async function northDakota() {
  const j = await getJson<{ features?: any[] }>("https://travelfiles.dot.nd.gov/geojson/cameras/cameras.json", { referer: "https://travel.dot.nd.gov/" });
  return keep(
    (j.features ?? []).map((f, i) => {
      const p = f.properties ?? {};
      const [lon, lat] = f.geometry?.coordinates ?? [];
      const lens: any[] = p.Cameras ?? [];
      const snap = s(lens.map((c) => s(c.FullPath || c.LinkPath)).find((u) => !!u));
      return row(p.Name ?? p.id ?? `nd${i}`, lat, lon, s(lens[0]?.Description) || p.Name, { road: p.Highways?.[0]?.HwyDesc, place: p.Region, snap, refresh: 5 });
    }),
  );
}
async function oklahoma() {
  const filter = '{"include":[{"relation":"mapCameras","scope":{"include":"streamDictionary","where":{"type":"Web"}}}]}';
  const poles = await getJson<any[]>("https://oktraffic.org/api/CameraPoles", { origin: "https://oktraffic.org", filter });
  const out: (CamRow | null)[] = [];
  for (const p of poles) {
    for (const m of p.mapCameras ?? []) {
      out.push(row(m.id ?? `${p.id}-${s(m.direction)}`, m.latitude, m.longitude, p.name, { place: m.city, dir: m.direction, hls: m.streamDictionary?.streamSrc }));
    }
  }
  return keep(out);
}
async function oregon() {
  const j = await getJson<{ features?: any[] }>("https://tripcheck.com/Scripts/map/data/cctvinventory.js");
  return keep(
    (j.features ?? []).map((f) => {
      const a = f.attributes ?? {};
      return row(a.cameraId ?? a.filename, a.latitude, a.longitude, a.title, { road: a.route, snap: a.filename ? `https://tripcheck.com/RoadCams/cams/${s(a.filename)}` : "" });
    }),
  );
}
async function virginia() {
  const j = await getJson<any>("https://511.vdot.virginia.gov/services/511/map/array/cameras", { referer: "https://511.vdot.virginia.gov/" });
  const feats: any[] = Array.isArray(j) ? j : (j.data ?? j.features ?? []);
  return keep(
    feats
      .filter((f) => f.properties?.active !== false)
      .map((f) => {
        const p = f.properties ?? {};
        const [lon, lat] = f.geometry?.coordinates ?? [];
        return row(p.id ?? p.name, lat, lon, p.description, { road: p.route, dir: p.direction, place: p.jurisdiction, snap: p.image_url, hls: p.https_url });
      }),
  );
}
async function westVirginia() {
  const js = await getText("https://wv511.org/wsvc/gmap.asmx/buildCamerasJSONjs", { referer: "https://wv511.org/" });
  const m = /(\[\s*\{"origin"[\s\S]*?\}\s*\])/.exec(js);
  if (!m) throw new Error("Camera list not found in WV511 response");
  const rows = JSON.parse(m[1]) as any[];
  return keep(
    rows.map((r) => {
      const loc = s(r.description).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\[[A-Za-z]{2,4}\]\s*/, "").slice(0, 80);
      const id = s(r.md5);
      return row(id, r.start_lat, r.start_lng, loc || r.title, { road: r.title, hls: id ? `https://vtc1.roadsummary.com/rtplive/${id}/playlist.m3u8` : "" });
    }),
  );
}
async function newYorkCity() {
  const list = await getJson<any[]>("https://webcams.nyctmc.org/api/cameras", { referer: "https://webcams.nyctmc.org/" });
  return keep(list.filter((c) => s(c.isOnline) !== "false").map((c) => row(c.id, c.latitude, c.longitude, c.name, { place: c.area, snap: c.imageUrl || (c.id ? `https://webcams.nyctmc.org/api/cameras/${s(c.id)}/image` : ""), refresh: 1 })));
}
async function ohio() {
  const key = (process.env.OHGO_API_KEY ?? "").trim();
  if (!key) throw new Error("Needs a free OHGO_API_KEY (publicapi.ohgo.com) in the Vercel project");
  const j = await getJson<{ results?: any[] }>("https://publicapi.ohgo.com/api/v1/cameras?page-all=true", { authorization: `APIKEY ${key}` });
  return keep(
    (j.results ?? []).map((c) => {
      const v: any[] = c.cameraViews ?? [];
      return row(c.id, c.latitude, c.longitude, c.location ?? c.description, { snap: v[0]?.largeUrl ?? v[0]?.smallUrl, dir: v[0]?.direction });
    }),
  );
}
async function washington() {
  const key = (process.env.WSDOT_API_KEY ?? "").trim();
  if (!key) throw new Error("Needs a free WSDOT_API_KEY (wsdot.wa.gov/traffic/api) in the Vercel project");
  const list = await getJson<any[]>(`https://wsdot.wa.gov/Traffic/api/HighwayCameras/HighwayCamerasREST.svc/GetCamerasAsJson?AccessCode=${encodeURIComponent(key)}`);
  return keep(list.filter((c) => c.IsActive !== false).map((c) => row(c.CameraID, c.CameraLocation?.Latitude, c.CameraLocation?.Longitude, c.Title, { road: c.CameraLocation?.RoadName, snap: c.ImageURL })));
}

export const STATE_ADAPTERS: Record<string, () => Promise<CamRow[]>> = {
  al: alabama,
  ar: arkansas,
  co: () => cars511x("co"),
  de: delaware,
  ia: () => graphql511("www.511ia.org"),
  in: () => graphql511("511in.org"),
  ks: () => graphql511("www.kandrive.gov"),
  ky: kentucky,
  ma: () => graphql511("mass511.com"),
  md: maryland,
  mn: () => cars511x("mn"),
  mo: missouri,
  nd: northDakota,
  nb: () => graphql511("www.511.nebraska.gov"),
  ny: () => cars511x("nysdot"),
  nyc: newYorkCity,
  oh: ohio,
  ok: oklahoma,
  or: oregon,
  sc: () => iterisGeojson("sc"),
  sd: () => iterisGeojson("sd"),
  va: virginia,
  wa: washington,
  wv: westVirginia,
};
