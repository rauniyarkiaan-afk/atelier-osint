import { useEffect, useMemo, useState } from "react";
import { Cctv, Search, MapPin, LocateFixed, Map as MapIcon } from "lucide-react";
import { CAM_SOURCES, loadCameras, distanceKm, cameraToItem, type Camera } from "../lib/sources/cameras";
import { geocode, type Place } from "../lib/sources/geo";
import { CameraView } from "../components/map/CameraView";
import { Button, Card, ErrorBox, Input, Notice, PageHeader, Spinner, cx } from "../components/ui";

type SrcState = { cameras?: Camera[]; error?: string; loading?: boolean };
const PAGE = 12;

/** Public DOT traffic cameras near any place you search, 511PA first. */
export default function Cameras({ params }: { params: URLSearchParams }) {
  const [srcs, setSrcs] = useState<Record<string, SrcState>>({});
  const [filter, setFilter] = useState<string>(params.get("src") ?? "all");
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [point, setPoint] = useState<{ lat: number; lon: number; label: string } | null>(() => {
    const lat = Number(params.get("lat"));
    const lon = Number(params.get("lon"));
    return params.get("lat") ? { lat, lon, label: `${lat.toFixed(3)}, ${lon.toFixed(3)} (map centre)` } : { lat: 39.9526, lon: -75.1652, label: "Philadelphia, Pennsylvania" };
  });
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    const ids = filter === "all" ? CAM_SOURCES.map((s) => s.id) : [filter];
    for (const id of ids) {
      if (srcs[id]?.cameras || srcs[id]?.loading) continue;
      setSrcs((s) => ({ ...s, [id]: { loading: true } }));
      loadCameras(id)
        .then((r) => setSrcs((s) => ({ ...s, [id]: { cameras: r.cameras } })))
        .catch((e) => setSrcs((s) => ({ ...s, [id]: { error: (e as Error).message } })));
    }
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(PAGE), [filter, point]);

  const list = useMemo(() => {
    const ids = filter === "all" ? CAM_SOURCES.map((s) => s.id) : [filter];
    const all = ids.flatMap((id) => srcs[id]?.cameras ?? []);
    if (!point) return all.map((cam) => ({ cam, d: NaN }));
    return all.map((cam) => ({ cam, d: distanceKm(point, cam) })).sort((a, b) => a.d - b.d);
  }, [srcs, filter, point]);
  const loading = Object.values(srcs).some((s) => s.loading);
  const failed = Object.entries(srcs).filter(([, s]) => s.error);

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await geocode(q.trim());
      setPlaces(r);
      if (!r.length) setErr("No place found for that search.");
      else if (r.length === 1) choose(r[0]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const choose = (p: Place) => {
    setPoint({ lat: p.lat, lon: p.lon, label: p.name });
    setPlaces([]);
  };
  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      (p) => setPoint({ lat: p.coords.latitude, lon: p.coords.longitude, label: "Your location (from this browser, not stored)" }),
      () => setErr("Location permission was not granted."),
    );

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <PageHeader
        title="Live Traffic Cameras"
        icon={<Cctv className="size-5" />}
        subtitle="Public road cameras published by state transportation departments: 511PA (PennDOT), ten more 511 systems, and Caltrans. Search any place to see the nearest feeds."
        actions={<a href={point ? `#/map?lat=${point.lat}&lon=${point.lon}&z=11&cams=1` : "#/map"}><Button icon={<MapIcon className="size-4" />}>Show on map</Button></a>}
      />

      <Card className="space-y-3 p-4">
        <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Town, road, landmark or address — e.g. Harrisburg PA, I-76 King of Prussia" aria-label="Search a place" />
            {places.length > 1 && (
              <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-line-2 bg-panel shadow-xl">
                {places.map((p) => (
                  <button key={p.name + p.lat} type="button" onClick={() => choose(p)} className="block w-full truncate px-3 py-2 text-left text-[13px] hover:bg-raised">{p.name}</button>
                ))}
              </div>
            )}
          </div>
          <Button type="submit" variant="primary" icon={<Search className="size-4" />} loading={busy}>Find cameras</Button>
          <Button type="button" icon={<LocateFixed className="size-4" />} onClick={locate}>Near me</Button>
        </form>
        {err && <div className="text-[12px] text-amber-300">{err}</div>}
        <div className="flex flex-wrap gap-1.5">
          <Chip active={filter === "all"} onClick={() => setFilter("all")}>All sources</Chip>
          {CAM_SOURCES.map((s) => (
            <Chip key={s.id} active={filter === s.id} onClick={() => setFilter(s.id)}>
              {s.region}
              {srcs[s.id]?.cameras && <span className="ml-1 font-mono text-dim">{srcs[s.id].cameras!.length.toLocaleString()}</span>}
            </Chip>
          ))}
        </div>
        {point && (
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <MapPin className="size-3.5 text-cyan-400" /> Sorted by distance from <span className="text-text">{point.label}</span>
          </div>
        )}
      </Card>

      {failed.length > 0 && (
        <Notice tone="warn">
          Unavailable right now: {failed.map(([id, s]) => `${CAM_SOURCES.find((c) => c.id === id)?.name} (${s.error})`).join("; ")}. Other sources still load.
        </Notice>
      )}

      {list.length === 0 ? (
        loading ? <div className="flex items-center gap-2 p-6 text-muted"><Spinner /> Loading camera lists from the agencies…</div> : failed.length ? <ErrorBox error="No camera source could be reached." /> : null
      ) : (
        <>
          {point && list[0] && list[0].d > 150 && <Notice tone="warn">The nearest public camera is {Math.round(list[0].d)} km away. Coverage: {CAM_SOURCES.map((s) => s.region).join(", ")}.</Notice>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {list.slice(0, shown).map(({ cam, d }) => {
              const it = cameraToItem(cam);
              return (
                <div key={cam.src + cam.id} className="min-w-0">
                  <CameraView cam={it.camera!} name={cam.name} />
                  <div className="mt-1 flex items-center gap-2 px-0.5 text-[11px] text-dim">
                    <span className="truncate">{CAM_SOURCES.find((s) => s.id === cam.src)?.name}</span>
                    {Number.isFinite(d) && <span className="ml-auto shrink-0 font-mono">{d < 10 ? d.toFixed(1) : Math.round(d)} km</span>}
                    <a href={`#/map?lat=${cam.lat}&lon=${cam.lon}&z=14`} className="shrink-0 text-cyan-300 hover:underline">map</a>
                  </div>
                </div>
              );
            })}
          </div>
          {shown < list.length && (
            <div className="flex justify-center">
              <Button onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more ({(list.length - shown).toLocaleString()} left)</Button>
            </div>
          )}
        </>
      )}
      <p className="text-[11px] leading-relaxed text-dim">
        These are the same public road-condition cameras each agency shows on its own 511 website. Images refresh on the agency's schedule (usually every 1–5 minutes); Caltrans also publishes live video for some cameras. ATELIER OSINT does not record, store or analyse the footage, and does not identify vehicles or people.
      </p>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx("rounded-full border px-2.5 py-1 text-[12px]", active ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200" : "border-line-2 text-muted hover:text-text")}>
      {children}
    </button>
  );
}
