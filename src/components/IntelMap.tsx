import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MapContainer, TileLayer, ZoomControl, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { Search, Layers as LayersIcon, Crosshair, Loader2 } from "lucide-react";
import type { IntelItem } from "../lib/types";
import { BASEMAPS, type TileOverlay } from "../lib/basemaps";
import { geocode, type Place } from "../lib/sources/geo";
import { useSettings, updateSettings } from "../lib/settings";
import { InfoCard } from "./InfoCard";
import { cx, Spinner } from "./ui";

export interface MapLayer {
  id: string;
  label: string;
  color: string;
  items: IntelItem[];
  visible: boolean;
  loading?: boolean;
  error?: string;
  /** marker radius in px */
  radius?: (i: IntelItem) => number;
  colorFor?: (i: IntelItem) => string;
  /** draw item geometry (e.g., alert polygons) instead of/as well as a point */
  drawGeometry?: boolean;
  note?: string;
}
export interface MapView {
  bbox: [number, number, number, number];
  zoom: number;
  center: [number, number];
}

/** Imperative canvas layer: fast with thousands of points. */
function PointLayer({ layer, onSelect, selectedId }: { layer: MapLayer; onSelect: (i: IntelItem) => void; selectedId?: string }) {
  const map = useMap();
  useEffect(() => {
    if (!layer.visible) return;
    const group = L.layerGroup();
    const renderer = L.canvas({ padding: 0.3 });
    for (const it of layer.items) {
      if (!Number.isFinite(it.lat) || !Number.isFinite(it.lon)) continue;
      const color = layer.colorFor?.(it) ?? layer.color;
      if (layer.drawGeometry && it.geometry && it.geometry.type !== "Point") {
        const g = L.geoJSON(it.geometry as GeoJSON.GeoJsonObject, { style: { color, weight: 1, fillOpacity: 0.12, opacity: 0.7 }, renderer } as L.GeoJSONOptions);
        g.on("click", () => onSelect(it));
        g.addTo(group);
      }
      const m = L.circleMarker([it.lat, it.lon], {
        renderer,
        radius: layer.radius?.(it) ?? 4,
        color,
        weight: 1,
        fillColor: color,
        fillOpacity: 0.65,
        opacity: 0.95,
      });
      m.bindTooltip(it.name, { className: "intel-tip", direction: "top", offset: [0, -4] });
      m.on("click", () => onSelect(it));
      m.addTo(group);
    }
    group.addTo(map);
    return () => {
      group.remove();
    };
  }, [map, layer, onSelect]);

  // highlight ring for the selected item
  useEffect(() => {
    if (!selectedId) return;
    const it = layer.items.find((x) => x.id === selectedId);
    if (!it) return;
    const ring = L.circleMarker([it.lat, it.lon], { radius: (layer.radius?.(it) ?? 4) + 7, color: "#22d3ee", weight: 2, fill: false, interactive: false }).addTo(map);
    return () => {
      ring.remove();
    };
  }, [map, layer, selectedId]);
  return null;
}

function ViewWatcher({ onView }: { onView?: (v: MapView) => void }) {
  const map = useMap();
  const emit = () => {
    const b = map.getBounds();
    const w = Math.max(-180, b.getWest());
    const e = Math.min(180, b.getEast());
    onView?.({ bbox: [w, Math.max(-85, b.getSouth()), e, Math.min(85, b.getNorth())], zoom: map.getZoom(), center: [map.getCenter().lat, map.getCenter().lng] });
  };
  useMapEvents({ moveend: emit, zoomend: emit });
  useEffect(() => {
    emit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
function MouseCoords({ setPos }: { setPos: (p: [number, number] | null) => void }) {
  useMapEvents({ mousemove: (e) => setPos([e.latlng.lat, e.latlng.lng]), mouseout: () => setPos(null) });
  return null;
}
function MapClick({ onClick }: { onClick?: (lat: number, lon: number) => void }) {
  useMapEvents({ click: (e) => onClick?.(e.latlng.lat, e.latlng.lng) });
  return null;
}
function MapRef({ onReady }: { onReady?: (m: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onReady?.(map);
    const t = setTimeout(() => map.invalidateSize(), 150);
    return () => clearTimeout(t);
  }, [map, onReady]);
  return null;
}
function OverlayTiles({ o, onError }: { o: TileOverlay; onError: (id: string) => void }) {
  return (
    <TileLayer
      url={o.url}
      attribution={o.attribution}
      opacity={o.opacity ?? 0.8}
      zIndex={o.zIndex ?? 300}
      maxNativeZoom={o.maxNativeZoom}
      subdomains="abc"
      eventHandlers={{ tileerror: () => onError(o.id) }}
    />
  );
}

export function IntelMap({
  layers,
  tileOverlays = [],
  children,
  onView,
  onMapClick,
  onReady,
  selected,
  onSelect,
  initial,
  className,
  legendExtra,
  showSearch = true,
  topRight,
}: {
  layers: MapLayer[];
  tileOverlays?: TileOverlay[];
  children?: ReactNode;
  onView?: (v: MapView) => void;
  onMapClick?: (lat: number, lon: number) => void;
  onReady?: (m: L.Map) => void;
  selected?: IntelItem | null;
  onSelect?: (i: IntelItem | null) => void;
  initial?: { lat: number; lon: number; zoom: number };
  className?: string;
  legendExtra?: ReactNode;
  showSearch?: boolean;
  topRight?: ReactNode;
}) {
  const settings = useSettings();
  const [basemapId, setBasemapId] = useState(settings.basemap);
  const basemap = BASEMAPS.find((b) => b.id === basemapId) ?? BASEMAPS[0];
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [tileErrors, setTileErrors] = useState<Record<string, number>>({});
  const [internalSel, setInternalSel] = useState<IntelItem | null>(null);
  const sel = selected !== undefined ? selected : internalSel;
  const setSel = (i: IntelItem | null) => (onSelect ? onSelect(i) : setInternalSel(i));
  const mapRef = useRef<L.Map | null>(null);
  const start = initial ?? settings.homeView;
  const selectCb = useMemo(() => (i: IntelItem) => setSel(i), [onSelect]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={cx("relative h-full w-full overflow-hidden", className)}>
      <MapContainer center={[start.lat, start.lon]} zoom={start.zoom} minZoom={2} worldCopyJump zoomControl={false} preferCanvas className="h-full w-full" attributionControl>
        <TileLayer key={basemap.id} url={basemap.url} attribution={basemap.attribution} maxZoom={basemap.maxZoom} maxNativeZoom={basemap.maxNativeZoom} subdomains={basemap.subdomains ?? "abc"} />
        {basemap.labelsUrl && <TileLayer key={basemap.id + "-labels"} url={basemap.labelsUrl} maxZoom={basemap.maxZoom} maxNativeZoom={basemap.maxNativeZoom} zIndex={450} />}
        {tileOverlays.map((o) => (
          <OverlayTiles key={o.id + o.url} o={o} onError={(id) => setTileErrors((t) => ({ ...t, [id]: (t[id] ?? 0) + 1 }))} />
        ))}
        {children}
        {layers.map((l) => (
          <PointLayer key={l.id} layer={l} onSelect={selectCb} selectedId={sel?.id} />
        ))}
        <ZoomControl position="bottomright" />
        <ViewWatcher onView={onView} />
        <MouseCoords setPos={setPos} />
        <MapClick onClick={onMapClick} />
        <MapRef
          onReady={(m) => {
            mapRef.current = m;
            onReady?.(m);
          }}
        />
      </MapContainer>

      {showSearch && <PlaceSearch onPick={(p) => flyToPlace(mapRef.current, p)} />}

      <div className="absolute right-3 top-14 z-[1000] flex flex-col items-end gap-2 sm:top-3">
        <div className="flex items-center gap-1 rounded-md border border-line-2 bg-panel/95 p-1 shadow-lg">
          <LayersIcon className="ml-1 size-3.5 text-muted" />
          <select
            aria-label="Base map"
            value={basemapId}
            onChange={(e) => {
              setBasemapId(e.target.value as typeof basemapId);
              updateSettings({ basemap: e.target.value as typeof basemapId });
            }}
            className="bg-transparent px-1 py-1 text-xs text-text focus:outline-none"
          >
            {BASEMAPS.map((b) => (
              <option key={b.id} value={b.id} className="bg-panel">
                {b.label}
              </option>
            ))}
          </select>
          <button
            title="Reset to home view"
            className="rounded p-1 text-muted hover:bg-raised hover:text-text"
            onClick={() => mapRef.current?.flyTo([settings.homeView.lat, settings.homeView.lon], settings.homeView.zoom)}
          >
            <Crosshair className="size-3.5" />
          </button>
        </div>
        {topRight}
      </div>

      {/* Legend */}
      <div className="absolute bottom-7 left-3 z-[1000] max-w-[260px] rounded-md border border-line-2 bg-panel/95 px-3 py-2 text-[11px] shadow-lg">
        <div className="mb-1 font-semibold uppercase tracking-wide text-dim">Legend</div>
        {layers.filter((l) => l.visible).length === 0 && !legendExtra && <div className="text-muted">No data layers on</div>}
        {layers
          .filter((l) => l.visible)
          .map((l) => (
            <div key={l.id} className="flex items-center gap-2 py-0.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: l.color }} />
              <span className="flex-1 truncate text-text">{l.label}</span>
              {l.loading ? <Loader2 className="size-3 animate-spin text-cyan-400" /> : l.error ? <span className="text-rose-300" title={l.error}>unavailable</span> : <span className="font-mono text-muted">{l.items.length}</span>}
            </div>
          ))}
        {tileOverlays.map((o) => (
          <div key={o.id} className="flex items-center gap-2 py-0.5">
            <span className="size-2.5 shrink-0 rounded-sm border border-cyan-400/60 bg-cyan-400/20" />
            <span className="flex-1 truncate text-text">{o.label}</span>
            {tileErrors[o.id] ? <span className="text-amber-300" title="Some tiles failed to load from the provider">{tileErrors[o.id] > 20 ? "unavailable" : "partial"}</span> : <span className="text-muted">tiles</span>}
          </div>
        ))}
        {legendExtra}
      </div>

      {pos && (
        <div className="pointer-events-none absolute bottom-1 right-14 z-[1000] rounded bg-panel/90 px-2 py-0.5 font-mono text-[10px] text-muted">
          {pos[0].toFixed(4)}, {pos[1].toFixed(4)}
        </div>
      )}

      {sel && (
        <div className="absolute inset-x-2 bottom-2 z-[1100] max-h-[55%] sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-14 sm:max-h-[calc(100%-5rem)] sm:w-[360px]">
          <InfoCard item={sel} onClose={() => setSel(null)} className="h-full" />
        </div>
      )}
    </div>
  );
}

export function flyToPlace(map: L.Map | null, p: Place) {
  if (!map) return;
  if (p.bbox) {
    const [w, s, e, n] = p.bbox;
    map.flyToBounds([[s, w], [n, e]], { maxZoom: 12, duration: 1 });
  } else map.flyTo([p.lat, p.lon], 10);
}

function PlaceSearch({ onPick }: { onPick: (p: Place) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const run = async () => {
    const coord = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
    if (coord) {
      const lat = +coord[1];
      const lon = +coord[2];
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        onPick({ name: `${lat}, ${lon}`, lat, lon, type: "coordinates" });
        setResults(null);
        return;
      }
    }
    if (q.trim().length < 2) return;
    setLoading(true);
    setErr("");
    try {
      setResults(await geocode(q));
    } catch (e) {
      setErr((e as Error).message);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="absolute left-3 top-3 z-[1000] w-[min(340px,calc(100%-10rem))]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        className="flex items-center gap-1 rounded-md border border-line-2 bg-panel/95 pl-2.5 shadow-lg"
      >
        <Search className="size-4 shrink-0 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search country, city, place or lat,lon" className="h-9 min-w-0 flex-1 bg-transparent text-sm text-text placeholder:text-dim focus:outline-none" aria-label="Search places" />
        {loading && <Spinner className="mr-2" />}
      </form>
      {results && (
        <div className="mt-1 max-h-72 overflow-y-auto rounded-md border border-line-2 bg-panel shadow-xl">
          {err && <div className="px-3 py-2 text-xs text-rose-300">{err}</div>}
          {!err && results.length === 0 && <div className="px-3 py-2 text-xs text-muted">No places found.</div>}
          {results.map((r, i) => (
            <button
              key={i}
              onClick={() => {
                onPick(r);
                setResults(null);
              }}
              className="block w-full border-b border-line px-3 py-2 text-left text-xs last:border-0 hover:bg-raised"
            >
              <div className="text-text">{r.name}</div>
              <div className="text-dim">{r.type}</div>
            </button>
          ))}
          <div className="px-3 py-1.5 text-[10px] text-dim">Search by Nominatim / © OpenStreetMap contributors</div>
        </div>
      )}
    </div>
  );
}
