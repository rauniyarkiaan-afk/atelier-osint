// Public DOT traffic cameras: state 511 systems (via the Atelier server) and Caltrans.
import { fetchSource } from "../net";
import type { IntelItem } from "../types";

export interface CamSource { id: string; name: string; region: string; kind: "511" | "caltrans" | "state"; host: string; home: string }
export const CAM_SOURCES: CamSource[] = [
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
  { id: "fl", name: "FL511 (FDOT)", region: "Florida", kind: "511", host: "https://fl511.com", home: "https://fl511.com/cctv" },
  { id: "nc", name: "DriveNC (NCDOT)", region: "North Carolina", kind: "511", host: "https://drivenc.gov", home: "https://drivenc.gov/cctv" },
  { id: "ak", name: "Alaska 511 (DOT&PF)", region: "Alaska", kind: "511", host: "https://511.alaska.gov", home: "https://511.alaska.gov/cctv" },
  { id: "al", name: "ALGO Traffic (ALDOT)", region: "Alabama", kind: "state", host: "https://api.algotraffic.com", home: "https://algotraffic.com/" },
  { id: "ar", name: "IDriveArkansas (ARDOT)", region: "Arkansas", kind: "state", host: "https://layers.idrivearkansas.com", home: "https://www.idrivearkansas.com/" },
  { id: "co", name: "COtrip (CDOT)", region: "Colorado", kind: "state", host: "https://api-511x-co.carsprogram.org", home: "https://maps.cotrip.org/" },
  { id: "de", name: "DelDOT TMC", region: "Delaware", kind: "state", host: "https://tmc.deldot.gov", home: "https://deldot.gov/map/" },
  { id: "ia", name: "511 Iowa (Iowa DOT)", region: "Iowa", kind: "state", host: "https://www.511ia.org", home: "https://www.511ia.org/" },
  { id: "in", name: "511 Indiana (INDOT)", region: "Indiana", kind: "state", host: "https://511in.org", home: "https://511in.org/" },
  { id: "ks", name: "KanDrive (KDOT)", region: "Kansas", kind: "state", host: "https://www.kandrive.gov", home: "https://www.kandrive.gov/" },
  { id: "ky", name: "GoKY (KYTC)", region: "Kentucky", kind: "state", host: "https://services2.arcgis.com", home: "https://maps.kytc.ky.gov/trafficcameras/" },
  { id: "ma", name: "Mass511 (MassDOT)", region: "Massachusetts", kind: "state", host: "https://mass511.com", home: "https://mass511.com/" },
  { id: "md", name: "CHART (MDOT SHA)", region: "Maryland", kind: "state", host: "https://chartexp1.sha.maryland.gov", home: "https://chart.maryland.gov/" },
  { id: "mn", name: "511 Minnesota (MnDOT)", region: "Minnesota", kind: "state", host: "https://511mn.org", home: "https://511mn.org/" },
  { id: "mo", name: "MoDOT Traveler", region: "Missouri", kind: "state", host: "https://traveler.modot.org", home: "https://traveler.modot.org/map/" },
  { id: "nb", name: "511 Nebraska (NDOT)", region: "Nebraska", kind: "state", host: "https://www.511.nebraska.gov", home: "https://www.511.nebraska.gov/" },
  { id: "ny", name: "511NY (NYSDOT)", region: "New York", kind: "state", host: "https://api-511x-nysdot.carsprogram.org", home: "https://511ny.org/" },
  { id: "nyc", name: "NYC DOT Traffic Cameras", region: "New York City", kind: "state", host: "https://webcams.nyctmc.org", home: "https://webcams.nyctmc.org/" },
  { id: "nd", name: "ND Roads (NDDOT)", region: "North Dakota", kind: "state", host: "https://travelfiles.dot.nd.gov", home: "https://travel.dot.nd.gov/" },
  { id: "oh", name: "OHGO (ODOT)", region: "Ohio", kind: "state", host: "https://publicapi.ohgo.com", home: "https://www.ohgo.com/" },
  { id: "ok", name: "OKTraffic (ODOT)", region: "Oklahoma", kind: "state", host: "https://oktraffic.org", home: "https://oktraffic.org/" },
  { id: "or", name: "TripCheck (ODOT)", region: "Oregon", kind: "state", host: "https://tripcheck.com", home: "https://tripcheck.com/" },
  { id: "sc", name: "511SC (SCDOT)", region: "South Carolina", kind: "state", host: "https://sc.cdn.iteris-atis.com", home: "https://www.511sc.org/" },
  { id: "sd", name: "SD511 (SDDOT)", region: "South Dakota", kind: "state", host: "https://sd.cdn.iteris-atis.com", home: "https://www.sd511.org/" },
  { id: "va", name: "VA 511 (VDOT)", region: "Virginia", kind: "state", host: "https://511.vdot.virginia.gov", home: "https://511.vdot.virginia.gov/" },
  { id: "wa", name: "WSDOT Cameras", region: "Washington", kind: "state", host: "https://wsdot.wa.gov", home: "https://wsdot.com/travel/real-time/map/" },
  { id: "wv", name: "WV511 (WVDOH)", region: "West Virginia", kind: "state", host: "https://wv511.org", home: "https://wv511.org/" },
];

export interface Camera {
  src: string;
  id: string;
  lat: number;
  lon: number;
  name?: string;
  place?: string;
  road?: string;
  dir?: string;
  snapshot?: string;
  hls?: string;
  refreshSec?: number;
}

/** Cameras for one source. 511 lists come through the server (those sites don't allow browser requests). */
export async function loadCameras(srcId: string): Promise<{ cameras: Camera[]; fetchedAt: number }> {
  const src = CAM_SOURCES.find((s) => s.id === srcId)!;
  const r = await fetchSource<{ cameras: (string | number)[][]; fetchedAt: number; error?: string }>(src.kind === "511" ? "cameras511" : "caltrans", `/api/cameras?src=${srcId}`, { ttl: 60 * 60_000, timeout: 45_000, proxy: false });
  if (r.data.error) throw new Error(r.data.error);
  const cameras: Camera[] =
    src.kind === "511"
      ? r.data.cameras.map((c) => ({ src: srcId, id: String(c[0]), lat: c[1] as number, lon: c[2] as number }))
      : r.data.cameras.map((c) => ({ src: srcId, id: String(c[0]), lat: c[1] as number, lon: c[2] as number, name: String(c[3]), place: String(c[4]), road: String(c[5]), dir: String(c[6]), snapshot: String(c[7]), hls: String(c[8]) || undefined, refreshSec: Number(c[9]) * 60 }));
  return { cameras, fetchedAt: r.data.fetchedAt ?? r.fetchedAt };
}

export interface CameraDetail { name: string; images: { url: string; title: string; desc: string; refreshMs: number }[]; page: string }
const detailCache = new Map<string, Promise<CameraDetail>>();
export function cameraDetail(cam: { src: string; id: string; name?: string; snapshot?: string; refreshSec?: number }): Promise<CameraDetail> {
  const src = CAM_SOURCES.find((s) => s.id === cam.src)!;
  if (src.kind !== "511") return Promise.resolve({ name: cam.name ?? `${src.region} traffic camera`, images: cam.snapshot ? [{ url: cam.snapshot, title: cam.name ?? "", desc: "", refreshMs: (cam.refreshSec ?? 300) * 1000 }] : [], page: src.home });
  const key = `${cam.src}:${cam.id}`;
  if (!detailCache.has(key)) {
    const p = fetchSource<CameraDetail & { error?: string }>("cameras511", `/api/cameras?src=${cam.src}&id=${encodeURIComponent(cam.id)}`, { ttl: 6 * 3600_000, timeout: 20_000, proxy: false }).then((r) => {
      if (r.data.error) throw new Error(r.data.error);
      return { name: r.data.name, images: r.data.images, page: r.data.page ?? src.home };
    });
    p.catch(() => detailCache.delete(key));
    detailCache.set(key, p);
  }
  return detailCache.get(key)!;
}

export function cameraToItem(c: Camera): IntelItem {
  const src = CAM_SOURCES.find((s) => s.id === c.src)!;
  return {
    id: `cam-${c.src}-${c.id}`,
    layer: "cameras",
    name: c.name ?? `${src.region} traffic camera`,
    lat: c.lat,
    lon: c.lon,
    description: `Public road camera operated by ${src.name}. ${c.hls ? "Live video available from the agency." : "Still image, refreshed by the agency every few minutes."}`,
    sourceId: src.kind === "511" ? "cameras511" : "caltrans",
    sourceName: src.name,
    sourceUrl: src.home,
    reliability: "official",
    freshness: "live",
    category: "Traffic camera",
    camera: { src: c.src, id: c.id, snapshot: c.snapshot, hls: c.hls, refreshSec: c.refreshSec, page: src.home },
    facts: [
      ["Operator", src.name],
      ["Region", src.region],
      ...(c.road ? ([["Road", `${c.road}${c.dir ? ` (${c.dir})` : ""}`]] as [string, string][]) : []),
      ...(c.place ? ([["Near", c.place]] as [string, string][]) : []),
    ],
  };
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
