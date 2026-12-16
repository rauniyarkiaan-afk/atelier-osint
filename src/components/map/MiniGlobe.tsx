import { useEffect, useRef, useState } from "react";
import { geoOrthographic, geoPath, geoGraticule10 } from "d3-geo";
import { loadCountryShapes } from "../../lib/sources/geo";
import { getPointForecast, WMO } from "../../lib/sources/weather";
import { useAsync, useDebounced } from "../../lib/hooks";

/** Small spinning-globe instrument: shows where the map is looking, UTC clock and the weather at the centre. */
export function MiniGlobe({ center, zoom }: { center: [number, number]; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shapes = useAsync(() => loadCountryShapes(), []);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const c = useDebounced(center, 1200);
  const wx = useAsync(() => getPointForecast(c[0], c[1]), [c[0].toFixed(1), c[1].toFixed(1)]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const size = 132;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const proj = geoOrthographic().scale(size / 2 - 3).translate([size / 2, size / 2]).rotate([-center[1], -center[0]]).clipAngle(90);
    const path = geoPath(proj, ctx);
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(size * 0.4, size * 0.35, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, "#0e2a3d");
    g.addColorStop(1, "#030a12");
    ctx.beginPath();
    path({ type: "Sphere" });
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    path(geoGraticule10());
    ctx.strokeStyle = "rgba(34,211,238,0.12)";
    ctx.lineWidth = 0.5;
    ctx.stroke();
    if (shapes.data) {
      ctx.beginPath();
      path(shapes.data as never);
      ctx.fillStyle = "rgba(45,212,191,0.28)";
      ctx.fill();
      ctx.strokeStyle = "rgba(94,234,212,0.55)";
      ctx.lineWidth = 0.4;
      ctx.stroke();
    }
    // view footprint
    const span = Math.min(80, 360 / 2 ** zoom);
    ctx.beginPath();
    path({ type: "Polygon", coordinates: [[[center[1] - span, center[0] - span / 2], [center[1] + span, center[0] - span / 2], [center[1] + span, center[0] + span / 2], [center[1] - span, center[0] + span / 2], [center[1] - span, center[0] - span / 2]]] } as never);
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "#f43f5e";
    ctx.fill();
    ctx.beginPath();
    path({ type: "Sphere" });
    ctx.strokeStyle = "rgba(34,211,238,0.6)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }, [center, zoom, shapes.data]);

  const d = new Date(now);
  const cur = wx.data?.current;
  return (
    <div className="cc-panel flex items-center gap-3 p-2 pr-3">
      <canvas ref={ref} style={{ width: 132, height: 132 }} aria-label="Globe showing the current map view" />
      <div className="font-mono text-[11px] leading-5 text-cyan-100/90">
        <div className="text-lg font-semibold tracking-wider text-cyan-200">{d.toISOString().slice(11, 19)}<span className="ml-1 text-[10px] text-cyan-400/70">UTC</span></div>
        <div className="text-[10px] text-cyan-400/70">{d.toISOString().slice(0, 10)}</div>
        <div className="mt-1">{fmtLat(center[0])} {fmtLon(center[1])}</div>
        <div>ZOOM {zoom.toString().padStart(2, "0")}</div>
        {cur ? (
          <div className="mt-1 text-cyan-100" title="Open-Meteo model data for the map centre">
            {Math.round(cur.temp)}°C · {WMO[cur.code] ?? "—"}
            <div className="text-[10px] text-cyan-400/70">Wind {Math.round(cur.wind)} km/h · RH {cur.humidity}%</div>
          </div>
        ) : (
          <div className="mt-1 text-[10px] text-cyan-400/60">{wx.error ? "weather unavailable" : "weather…"}</div>
        )}
      </div>
    </div>
  );
}
const fmtLat = (v: number) => `${Math.abs(v).toFixed(3)}°${v >= 0 ? "N" : "S"}`;
const fmtLon = (v: number) => {
  const x = ((((v + 180) % 360) + 360) % 360) - 180;
  return `${Math.abs(x).toFixed(3)}°${x >= 0 ? "E" : "W"}`;
};
