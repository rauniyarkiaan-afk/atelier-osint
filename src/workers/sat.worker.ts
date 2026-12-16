/// <reference lib="webworker" />
// Propagates thousands of satellite orbits (SGP4) off the main thread.
import { json2satrec, propagate, gstime, eciToGeodetic, degreesLong, degreesLat, type SatRec, type OMMJsonObject } from "./sgp4";

let recs: (SatRec | null)[] = [];

type Msg = { type: "load"; omm: OMMJsonObject[] } | { type: "tick"; time: number } | { type: "track"; index: number; time: number; minutes: number };

function position(rec: SatRec, date: Date): [number, number, number] | null {
  const pv = propagate(rec, date);
  if (!pv || typeof pv.position === "boolean" || !pv.position) return null;
  const g = eciToGeodetic(pv.position, gstime(date));
  const v = pv.velocity && typeof pv.velocity !== "boolean" ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : NaN;
  void v;
  return [degreesLat(g.latitude), degreesLong(g.longitude), g.height];
}

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.type === "load") {
    recs = m.omm.map((o) => {
      try {
        return json2satrec(o);
      } catch {
        return null;
      }
    });
    (self as unknown as Worker).postMessage({ type: "loaded", count: recs.filter(Boolean).length });
  } else if (m.type === "tick") {
    const date = new Date(m.time);
    const out = new Float32Array(recs.length * 3).fill(NaN);
    recs.forEach((r, i) => {
      if (!r) return;
      const p = position(r, date);
      if (p && Number.isFinite(p[0])) {
        out[i * 3] = p[0];
        out[i * 3 + 1] = p[1];
        out[i * 3 + 2] = p[2];
      }
    });
    (self as unknown as Worker).postMessage({ type: "positions", time: m.time, data: out }, [out.buffer]);
  } else if (m.type === "track") {
    const r = recs[m.index];
    const pts: [number, number][] = [];
    if (r) for (let t = 0; t <= m.minutes; t += 1) {
      const p = position(r, new Date(m.time + t * 60_000));
      if (p) pts.push([p[0], p[1]]);
    }
    (self as unknown as Worker).postMessage({ type: "track", index: m.index, points: pts });
  }
};
