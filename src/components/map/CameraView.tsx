import { useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw, Video, ImageOff } from "lucide-react";
import { cameraDetail, CAM_SOURCES } from "../../lib/sources/cameras";
import type { CameraRef } from "../../lib/types";
import { useAsync } from "../../lib/hooks";
import { cx, Spinner } from "../ui";
import { AiTraffic } from "./AiTraffic";

/** Shows a public DOT camera: live HLS video when the agency publishes it, otherwise its still image refreshed on the agency's schedule. */
export function CameraView({ cam, name, compact, className }: { cam: CameraRef; name?: string; compact?: boolean; className?: string }) {
  const detail = useAsync(() => cameraDetail({ src: cam.src, id: cam.id, name, snapshot: cam.snapshot, refreshSec: cam.refreshSec }), [cam.src, cam.id]);
  const [view, setView] = useState(0);
  const [mode, setMode] = useState<"video" | "image">(cam.hls ? "video" : "image");
  const imgs = detail.data?.images ?? [];
  const img = imgs[Math.min(view, imgs.length - 1)];
  const src = CAM_SOURCES.find((s) => s.id === cam.src);
  return (
    <div className={cx("overflow-hidden rounded-md border border-cyan-500/20 bg-black", className)}>
      <div className="relative aspect-[4/3] w-full bg-black">
        {detail.loading && !detail.data ? (
          <div className="grid h-full place-items-center"><Spinner /></div>
        ) : detail.error ? (
          <div className="grid h-full place-items-center p-3 text-center text-[11px] text-rose-300">Camera unavailable: {detail.error}</div>
        ) : mode === "video" && cam.hls ? (
          <HlsVideo url={cam.hls} poster={img?.url} onFail={img ? () => setMode("image") : undefined} />
        ) : img ? (
          <Snapshot url={img.url} refreshMs={img.refreshMs || 120_000} />
        ) : (
          <div className="grid h-full place-items-center text-[11px] text-muted"><ImageOff className="mb-1 size-5" />No image published</div>
        )}
        <div className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-red-300">
          <span className="size-1.5 animate-pulse rounded-full bg-red-500" />
          {mode === "video" && cam.hls ? "Live video" : "Live still"}
        </div>
        {compact && (detail.data?.name || name) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1 pt-4 text-[10px] font-medium text-slate-100">{detail.data?.name || name}</div>
        )}
      </div>
      {!compact && (
        <div className="space-y-1 border-t border-cyan-500/15 px-2 py-1.5 text-[11px]">
          {(detail.data?.name || name) && <div className="truncate font-medium text-text">{detail.data?.name || name}</div>}
          {img?.title && img.title !== detail.data?.name && <div className="truncate text-muted">{img.title}{img.desc ? ` · ${img.desc}` : ""}</div>}
          <div className="flex flex-wrap items-center gap-1.5">
            {imgs.length > 1 && imgs.map((im, i) => (
              <button key={im.url} onClick={() => { setView(i); setMode("image"); }} className={cx("rounded border px-1.5 py-0.5", i === view && mode === "image" ? "border-cyan-400/60 text-cyan-200" : "border-line-2 text-muted")}>View {i + 1}</button>
            ))}
            {cam.hls && (
              <button onClick={() => setMode(mode === "video" ? "image" : "video")} className="inline-flex items-center gap-1 rounded border border-line-2 px-1.5 py-0.5 text-muted hover:text-text">
                <Video className="size-3" /> {mode === "video" ? "Still image" : "Live video"}
              </button>
            )}
            <a href={detail.data?.page ?? src?.home} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-cyan-300 hover:underline">
              {src?.name ?? "Agency"} <ExternalLink className="size-3" />
            </a>
          </div>
          <AiTraffic imageUrl={img?.url} />
        </div>
      )}
    </div>
  );
}

function Snapshot({ url, refreshMs }: { url: string; refreshMs: number }) {
  // Agencies update stills every ~10 s–2 min; poll every 10–15 s and swap only when the next frame has fully loaded.
  const every = Math.min(15_000, Math.max(10_000, refreshMs || 10_000));
  const bust = () => url + (url.includes("?") ? "&" : "?") + "t=" + Date.now();
  const [shown, setShown] = useState(bust);
  const [err, setErr] = useState(false);
  const [at, setAt] = useState(Date.now());
  const [res, setRes] = useState<string | null>(null);
  const [, force] = useState(0);
  useEffect(() => {
    setShown(bust());
    const t = setInterval(() => {
      const next = bust();
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        setShown(next);
        setAt(Date.now());
        setErr(false);
      };
      img.src = next;
    }, every);
    const tick = setInterval(() => force((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      clearInterval(tick);
    };
  }, [url, every]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err)
    return (
      <div className="grid h-full place-items-center p-3 text-center text-[11px] text-muted">
        The agency did not return an image (camera may be offline).
        <button onClick={() => { setErr(false); setShown(bust()); }} className="mt-1 inline-flex items-center gap-1 text-cyan-300"><RefreshCw className="size-3" /> Retry</button>
      </div>
    );
  return (
    <>
      <img
        src={shown}
        alt="Traffic camera still image"
        className="h-full w-full bg-black object-contain"
        onLoad={(e) => e.currentTarget.naturalWidth && setRes(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)}
        onError={() => setErr(true)}
        referrerPolicy="no-referrer"
      />
      <div className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1 font-mono text-[9px] text-slate-300" title={`Checked every ${Math.round(every / 1000)} s; the agency publishes a new frame roughly every ${Math.max(10, Math.round(refreshMs / 1000))} s–2 min`}>
        {res ? `${res} · ` : ""}refreshed {Math.max(0, Math.round((Date.now() - at) / 1000))}s ago
      </div>
    </>
  );
}

function HlsVideo({ url, poster, onFail }: { url: string; poster?: string; onFail?: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<string | null>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    setRes(null);
    let destroy: (() => void) | undefined;
    if (v.canPlayType("application/vnd.apple.mpegurl")) {
      v.src = url;
      v.onerror = () => (onFail ? onFail() : setErr("Stream offline or blocked by the agency."));
    } else {
      void import("hls.js").then(({ default: Hls }) => {
        if (!Hls.isSupported()) return setErr("This browser cannot play the stream.");
        // Always aim for the agency's sharpest rendition: start on the top level, never cap to the player size.
        const h = new Hls({ lowLatencyMode: true, capLevelToPlayerSize: false, abrEwmaDefaultEstimate: 8_000_000, abrBandWidthUpFactor: 0.95 });
        h.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
          if (d.levels.length < 2) return;
          let top = 0;
          d.levels.forEach((l, i) => {
            const a = d.levels[top];
            if ((l.width || 0) * (l.height || 0) > (a.width || 0) * (a.height || 0) || ((l.width || 0) * (l.height || 0) === (a.width || 0) * (a.height || 0) && l.bitrate > a.bitrate)) top = i;
          });
          h.startLevel = top;
        });
        h.loadSource(url);
        h.attachMedia(v);
        h.on(Hls.Events.ERROR, (_e, d) => {
          // Some agencies block outside players; fall back to the still image instead of a dead tile.
          if (d.fatal) (onFail ? onFail() : setErr("Stream offline or blocked by the agency."));
        });
        destroy = () => h.destroy();
      });
    }
    return () => destroy?.();
  }, [url]);
  if (err) return <div className="grid h-full place-items-center p-3 text-center text-[11px] text-muted">{err}</div>;
  return (
    <>
      <video
        ref={ref}
        poster={poster}
        autoPlay
        muted
        playsInline
        controls
        onLoadedMetadata={(e) => e.currentTarget.videoWidth && setRes(`${e.currentTarget.videoWidth}×${e.currentTarget.videoHeight}`)}
        className="h-full w-full bg-black object-contain"
      />
      {res && <div className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1 font-mono text-[9px] text-slate-300" title="Native resolution the agency streams at">{res}</div>}
    </>
  );
}
