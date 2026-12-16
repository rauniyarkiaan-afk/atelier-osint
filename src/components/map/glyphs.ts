// Canvas glyphs: Lucide icons converted to Path2D, plus aircraft / vessel silhouettes.
import { Flame, Waves, Wind, Mountain, Activity, Cctv, Zap, Anchor, TriangleAlert, Radio, Snowflake, Droplets, Newspaper, PlaneLanding, CloudLightning, Satellite, Factory, TrainFront, Landmark, Siren, type IconNode } from "lucide";

function iconPath(node: IconNode): Path2D {
  const p = new Path2D();
  for (const [tag, a] of node as unknown as [string, Record<string, string | number>][]) {
    const n = (k: string) => Number(a[k] ?? 0);
    if (tag === "path") p.addPath(new Path2D(String(a.d)));
    else if (tag === "circle") {
      p.moveTo(n("cx") + n("r"), n("cy"));
      p.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
    } else if (tag === "line") {
      p.moveTo(n("x1"), n("y1"));
      p.lineTo(n("x2"), n("y2"));
    } else if (tag === "rect") {
      const r = n("rx");
      if (r && p.roundRect) p.roundRect(n("x"), n("y"), n("width"), n("height"), r);
      else p.rect(n("x"), n("y"), n("width"), n("height"));
    } else if (tag === "polyline" || tag === "polygon") {
      const pts = String(a.points).trim().split(/[\s,]+/).map(Number);
      p.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
      if (tag === "polygon") p.closePath();
    } else if (tag === "ellipse") {
      p.moveTo(n("cx") + n("rx"), n("cy"));
      p.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, Math.PI * 2);
    }
  }
  return p;
}

const cache = new Map<string, Path2D>();
const ICONS: Record<string, IconNode> = { Flame, Waves, Wind, Mountain, Activity, Cctv, Zap, Anchor, TriangleAlert, Radio, Snowflake, Droplets, Newspaper, PlaneLanding, CloudLightning, Satellite, Factory, TrainFront, Landmark, Siren };
export type IconName = keyof typeof ICONS;
export function getIcon(name: IconName) {
  if (!cache.has(name)) cache.set(name, iconPath(ICONS[name]));
  return cache.get(name)!;
}

// Silhouettes drawn pointing "up" (north) around the origin, unit ≈ 1 px at size 1.
export const PLANE = new Path2D("M0,-7 L1.2,-4.5 L1.2,-1.5 L7,1.6 L7,3 L1.2,1.4 L0.9,5 L2.6,6.4 L2.6,7.3 L0,6.6 L-2.6,7.3 L-2.6,6.4 L-0.9,5 L-1.2,1.4 L-7,3 L-7,1.6 L-1.2,-1.5 L-1.2,-4.5 Z");
export const SHIP = new Path2D("M0,-6 L3.2,2 L3.2,5.5 L-3.2,5.5 L-3.2,2 Z");

export interface BadgeStyle {
  color: string;
  icon?: IconName;
  size?: number; // diameter in px
  ring?: string;
  label?: string;
}

/** Circular badge with an icon, like command-centre map pins. */
export function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, s: BadgeStyle, highlight = false) {
  const d = s.size ?? 18;
  const r = d / 2;
  ctx.beginPath();
  ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(4,8,16,0.85)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = s.color;
  ctx.fill();
  if (s.ring || highlight) {
    ctx.lineWidth = highlight ? 2.5 : 1.5;
    ctx.strokeStyle = highlight ? "#22d3ee" : s.ring!;
    ctx.stroke();
  }
  if (s.icon) {
    const p = getIcon(s.icon);
    const k = (d * 0.58) / 24;
    ctx.save();
    ctx.translate(x - 12 * k, y - 12 * k);
    ctx.scale(k, k);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.stroke(p);
    ctx.restore();
  } else if (s.label) {
    ctx.fillStyle = "#04121a";
    ctx.font = `600 ${Math.round(d * 0.5)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.label, x, y + 0.5);
  }
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: Path2D, x: number, y: number, headingDeg: number, scale: number, fill: string, highlight = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((headingDeg || 0) * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.fillStyle = fill;
  ctx.strokeStyle = highlight ? "#22d3ee" : "rgba(2,6,14,0.75)";
  ctx.lineWidth = (highlight ? 2 : 0.9) / scale;
  ctx.fill(shape);
  ctx.stroke(shape);
  ctx.restore();
}

export function drawCamera(ctx: CanvasRenderingContext2D, x: number, y: number, live: boolean, highlight = false) {
  const w = 9;
  ctx.fillStyle = "rgba(4,8,16,0.85)";
  ctx.fillRect(x - w / 2 - 1, y - w / 2 - 1, w + 2, w + 2);
  ctx.fillStyle = live ? "#22c55e" : "#14b8a6";
  ctx.fillRect(x - w / 2, y - w / 2, w, w);
  ctx.fillStyle = "#04121a";
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fill();
  if (highlight) {
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 2;
    ctx.strokeRect(x - w / 2 - 3, y - w / 2 - 3, w + 6, w + 6);
  }
}

export function drawCross(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, size = 2.6, highlight = false) {
  ctx.strokeStyle = highlight ? "#22d3ee" : color;
  ctx.lineWidth = highlight ? 2.5 : 1.3;
  ctx.beginPath();
  ctx.moveTo(x - size, y - size);
  ctx.lineTo(x + size, y + size);
  ctx.moveTo(x + size, y - size);
  ctx.lineTo(x - size, y + size);
  ctx.stroke();
}

export function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, r = 2.2, highlight = false) {
  ctx.beginPath();
  ctx.arc(x, y, highlight ? r + 2 : r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (highlight) {
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
