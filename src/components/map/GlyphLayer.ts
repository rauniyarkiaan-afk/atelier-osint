// A single canvas overlay that draws every point layer (tens of thousands of glyphs) and does hit-testing.
import L from "leaflet";
import type { IntelItem } from "../../lib/types";
import { drawBadge, drawCamera, drawCross, drawDot, drawShape, PLANE, SHIP, type BadgeStyle } from "./glyphs";

export type GlyphKind = "badge" | "plane" | "ship" | "camera" | "cross" | "dot";
export interface GlyphGroup {
  id: string;
  kind: GlyphKind;
  items: IntelItem[];
  visible: boolean;
  z: number;
  minZoom?: number;
  color?: (i: IntelItem) => string;
  badge?: (i: IntelItem) => BadgeStyle;
  size?: (i: IntelItem) => number;
}
interface Hit {
  x: number;
  y: number;
  r: number;
  item: IntelItem;
}

export class GlyphLayer extends L.Layer {
  private groups: GlyphGroup[] = [];
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private raf = 0;
  private hits: Hit[] = [];
  private selectedId?: string;
  private lmap?: L.Map;
  constructor(
    private onPick: (i: IntelItem | null, e: L.LeafletMouseEvent) => void,
    private onHover: (i: IntelItem | null, p?: L.Point) => void,
  ) {
    super();
  }
  setGroups(g: GlyphGroup[]) {
    this.groups = [...g].sort((a, b) => a.z - b.z);
    this.schedule();
  }
  refresh() {
    this.schedule();
  }
  setSelected(id?: string) {
    this.selectedId = id;
    this.schedule();
  }
  onAdd(map: L.Map) {
    this.lmap = map;
    if (!map.getPane("glyphs")) {
      const p = map.createPane("glyphs");
      p.style.zIndex = "450";
      p.style.pointerEvents = "none";
    }
    this.canvas = L.DomUtil.create("canvas", "leaflet-zoom-hide") as HTMLCanvasElement;
    this.canvas.style.position = "absolute";
    this.ctx = this.canvas.getContext("2d")!;
    map.getPane("glyphs")!.appendChild(this.canvas);
    map.on("move zoomend resize viewreset", this.schedule, this);
    map.on("click", this.handleClick, this);
    map.on("mousemove", this.handleMove, this);
    this.draw();
    return this;
  }
  onRemove(map: L.Map) {
    map.off("move zoomend resize viewreset", this.schedule, this);
    map.off("click", this.handleClick, this);
    map.off("mousemove", this.handleMove, this);
    this.canvas.remove();
    cancelAnimationFrame(this.raf);
    return this;
  }
  private schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }
  private draw() {
    const map = this.lmap;
    if (!map) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== size.x * dpr || this.canvas.height !== size.y * dpr) {
      this.canvas.width = size.x * dpr;
      this.canvas.height = size.y * dpr;
      this.canvas.style.width = `${size.x}px`;
      this.canvas.style.height = `${size.y}px`;
    }
    L.DomUtil.setPosition(this.canvas, map.containerPointToLayerPoint([0, 0]));
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    const zoom = map.getZoom();
    const centerLng = map.getCenter().lng;
    const hits: Hit[] = [];
    let selected: { g: GlyphGroup; i: IntelItem; x: number; y: number } | null = null;
    const pad = 20;
    for (const g of this.groups) {
      if (!g.visible || (g.minZoom !== undefined && zoom < g.minZoom)) continue;
      const scale = zoom <= 2 ? 0.75 : zoom <= 4 ? 0.9 : zoom <= 7 ? 1.05 : 1.2;
      for (const it of g.items) {
        if (!Number.isFinite(it.lat) || !Number.isFinite(it.lon)) continue;
        const base = it.lon + 360 * Math.round((centerLng - it.lon) / 360);
        for (const off of [-360, 0, 360]) {
          const pt = map.latLngToContainerPoint([it.lat, base + off]);
          if (pt.x < -pad || pt.y < -pad || pt.x > size.x + pad || pt.y > size.y + pad) continue;
          if (it.id === this.selectedId) selected = { g, i: it, x: pt.x, y: pt.y };
          const r = this.drawOne(ctx, g, it, pt.x, pt.y, scale, false);
          hits.push({ x: pt.x, y: pt.y, r, item: it });
        }
      }
    }
    if (selected) this.drawOne(ctx, selected.g, selected.i, selected.x, selected.y, 1.25, true);
    this.hits = hits;
  }
  private drawOne(ctx: CanvasRenderingContext2D, g: GlyphGroup, it: IntelItem, x: number, y: number, scale: number, hl: boolean): number {
    switch (g.kind) {
      case "badge": {
        const b = g.badge?.(it) ?? { color: g.color?.(it) ?? "#22d3ee" };
        const d = (b.size ?? 18) * scale;
        drawBadge(ctx, x, y, { ...b, size: d }, hl);
        return d / 2;
      }
      case "plane":
        drawShape(ctx, PLANE, x, y, it.heading ?? 0, 0.95 * scale, g.color?.(it) ?? "#e0f2fe", hl);
        return 7 * scale;
      case "ship":
        drawShape(ctx, SHIP, x, y, it.heading ?? 0, 1.1 * scale, g.color?.(it) ?? "#a3e635", hl);
        return 6 * scale;
      case "camera":
        drawCamera(ctx, x, y, !!it.camera?.hls, hl);
        return 6;
      case "cross":
        drawCross(ctx, x, y, g.color?.(it) ?? "#c4b5fd", 2.4 * scale, hl);
        return 4;
      default: {
        const r = (g.size?.(it) ?? 2.5) * scale;
        drawDot(ctx, x, y, g.color?.(it) ?? "#22d3ee", r, hl);
        return r + 1;
      }
    }
  }
  private hitTest(p: L.Point): IntelItem | null {
    for (let k = this.hits.length - 1; k >= 0; k--) {
      const h = this.hits[k];
      const dx = h.x - p.x;
      const dy = h.y - p.y;
      if (dx * dx + dy * dy <= (h.r + 4) ** 2) return h.item;
    }
    return null;
  }
  private handleClick(e: L.LeafletMouseEvent) {
    this.onPick(this.hitTest(e.containerPoint), e);
  }
  private lastMove = 0;
  private handleMove(e: L.LeafletMouseEvent) {
    const now = performance.now();
    if (now - this.lastMove < 40) return;
    this.lastMove = now;
    const it = this.hitTest(e.containerPoint);
    this.lmap!.getContainer().style.cursor = it ? "pointer" : "";
    this.onHover(it, e.containerPoint);
  }
}
