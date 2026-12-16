// Public traffic-camera directory: state 511 systems (Iteris "511 platform") and Caltrans CCTV.
// These are official, public DOT road cameras. Only their published snapshots/streams are used;
// no image analysis, recognition or plate reading of any kind is performed.

export interface CameraSource {
  id: string;
  name: string;
  region: string;
  kind: "511" | "caltrans";
  host: string;
  home: string;
}
export const CAMERA_SOURCES: CameraSource[] = [
  { id: "pa", name: "511PA (PennDOT)", region: "Pennsylvania", kind: "511", host: "https://www.511pa.com", home: "https://www.511pa.com/cctv" },
  { id: "ga", name: "511GA (GDOT)", region: "Georgia", kind: "511", host: "https://511ga.org", home: "https://511ga.org/cctv" },
  { id: "az", name: "AZ511 (ADOT)", region: "Arizona", kind: "511", host: "https://www.az511.gov", home: "https://www.az511.gov/cctv" },
  { id: "wi", name: "511WI (WisDOT)", region: "Wisconsin", kind: "511", host: "https://511wi.gov", home: "https://511wi.gov/cctv" },
  { id: "nv", name: "Nevada 511 (NDOT)", region: "Nevada", kind: "511", host: "https://www.nvroads.com", home: "https://www.nvroads.com/cctv" },
  { id: "id", name: "Idaho 511 (ITD)", region: "Idaho", kind: "511", host: "https://511.idaho.gov", home: "https://511.idaho.gov/cctv" },
  { id: "ut", name: "UDOT Traffic", region: "Utah", kind: "511", host: "https://udottraffic.utah.gov", home: "https://udottraffic.utah.gov/cctv" },
  { id: "la", name: "511LA (LADOTD)", region: "Louisiana", kind: "511", host: "https://www.511la.org", home: "https://www.511la.org/cctv" },
  { id: "ct", name: "CTroads (CTDOT)", region: "Connecticut", kind: "511", host: "https://ctroads.org", home: "https://ctroads.org/cctv" },
  { id: "ne", name: "New England 511", region: "Maine, New Hampshire, Vermont", kind: "511", host: "https://newengland511.org", home: "https://newengland511.org/cctv" },
  { id: "ca", name: "Caltrans CCTV", region: "California", kind: "caltrans", host: "https://cwwp2.dot.ca.gov", home: "https://cwwp2.dot.ca.gov/vm/iframemap.htm" },
];

const UA = "AtelierOSINT/1.0 (public traffic camera directory)";
const cacheHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "public, s-maxage=21600, stale-while-revalidate=86400, max-age=1800" };
const json = (d: unknown, status = 200, headers: Record<string, string> = cacheHeaders) => new Response(JSON.stringify(d), { status, headers });

/** GET /api/cameras            → list of sources
 *  GET /api/cameras?src=pa     → compact camera list for one source
 *  GET /api/cameras?src=pa&id=40 → one camera's name and snapshot images (511 sources) */
export async function camerasRoute(url: URL): Promise<Response> {
  const srcId = url.searchParams.get("src");
  if (!srcId) return json({ sources: CAMERA_SOURCES });
  const src = CAMERA_SOURCES.find((s) => s.id === srcId);
  if (!src) return json({ error: "Unknown camera source" }, 404, { "content-type": "application/json" });
  const id = url.searchParams.get("id");
  try {
    if (src.kind === "511") return id ? await detail511(src, id) : await list511(src);
    return await listCaltrans(src);
  } catch (e) {
    return json({ error: `${src.name}: ${(e as Error).message}` }, 502, { "content-type": "application/json", "cache-control": "no-store" });
  }
}

async function get(u: string, timeout = 20_000) {
  const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json,text/html;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

// 511 platform: one request returns every camera site with its position.
async function list511(src: CameraSource) {
  const r = await get(`${src.host}/map/mapIcons/Cameras`);
  const j = (await r.json()) as { item2?: { itemId: string; location: [number, number] }[] };
  const cams = (j.item2 ?? []).filter((c) => Array.isArray(c.location)).map((c) => [c.itemId, Math.round(c.location[0] * 1e5) / 1e5, Math.round(c.location[1] * 1e5) / 1e5]);
  return json({ source: src.id, fetchedAt: Date.now(), cameras: cams });
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
async function detail511(src: CameraSource, id: string) {
  if (!/^[\w-]{1,20}$/.test(id)) return json({ error: "Bad id" }, 400, { "content-type": "application/json" });
  const r = await get(`${src.host}/tooltip/Cameras/${encodeURIComponent(id)}?lang=en&noCss=true`, 12_000);
  const html = await r.text();
  const name = decode(/CameraTooltipDescriptionColumn[^>]*>\s*<strong>([\s\S]*?)<\/strong>/i.exec(html)?.[1] ?? "") || decode(/data-fs-title="([^"]*)"/i.exec(html)?.[1] ?? "") || `Camera ${id}`;
  const images: { url: string; title: string; desc: string; refreshMs: number }[] = [];
  const re = /<img[^>]+(?:data-lazy|src)="(\/map\/Cctv\/[^"?]+)[^"]*"[^>]*>/gi;
  for (let m; (m = re.exec(html)); ) {
    const tag = m[0];
    images.push({
      url: `${src.host}${m[1]}`,
      title: decode(/data-fs-title="([^"]*)"/i.exec(tag)?.[1] ?? name),
      desc: decode(/data-fs-desc="([^"]*)"/i.exec(tag)?.[1] ?? ""),
      refreshMs: Number(/data-refresh-rate="(\d+)"/i.exec(tag)?.[1] ?? 60000) || 60000,
    });
  }
  return json({ source: src.id, id, name, images, page: src.home, fetchedAt: Date.now() }, 200, { ...cacheHeaders, "cache-control": "public, s-maxage=86400, max-age=3600" });
}

// Caltrans: one JSON file per district (1–12) with name, location, snapshot and (often) a public HLS stream.
type CaltransRow = {
  cctv: {
    index: string;
    inService: string;
    location: { locationName: string; nearbyPlace: string; latitude: string; longitude: string; direction: string; county: string; route: string; district: string };
    imageData: { streamingVideoURL?: string; static?: { currentImageURL?: string; currentImageUpdateFrequency?: string } };
  };
};
async function listCaltrans(src: CameraSource) {
  const districts = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const results = await Promise.allSettled(districts.map((d) => get(`${src.host}/data/d${Number(d)}/cctv/cctvStatusD${d}.json`, 25_000).then((r) => r.json() as Promise<{ data: CaltransRow[] }>)));
  const cams: (string | number)[][] = [];
  let failed = 0;
  results.forEach((res, i) => {
    if (res.status !== "fulfilled") {
      failed++;
      return;
    }
    for (const row of res.value.data ?? []) {
      const c = row.cctv;
      if (c.inService !== "true") continue;
      const lat = Number(c.location.latitude);
      const lon = Number(c.location.longitude);
      const img = c.imageData?.static?.currentImageURL ?? "";
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !img) continue;
      cams.push([
        `d${districts[i]}-${c.index}`,
        Math.round(lat * 1e5) / 1e5,
        Math.round(lon * 1e5) / 1e5,
        c.location.locationName,
        c.location.nearbyPlace ?? "",
        c.location.route ?? "",
        c.location.direction ?? "",
        img,
        c.imageData?.streamingVideoURL ?? "",
        Number(c.imageData?.static?.currentImageUpdateFrequency ?? 5) || 5,
      ]);
    }
  });
  if (!cams.length) throw new Error("No Caltrans districts could be read");
  return json({ source: src.id, fetchedAt: Date.now(), failedDistricts: failed, cameras: cams });
}
