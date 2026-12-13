import { useCallback, useEffect, useRef, useState } from "react";
import { getSettings } from "./settings";

export interface AsyncState<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  reload: () => void;
}

/** Runs an async loader on mount and whenever deps change. Keeps previous data while reloading. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { enabled?: boolean; refreshMs?: number } = {}): AsyncState<T> {
  const { enabled = true } = opts;
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(enabled);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    setError(undefined);
    fn()
      .then((d) => {
        if (id === seq.current) setData(d);
      })
      .catch((e) => {
        if (id === seq.current) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);

  // Optional auto-refresh: explicit refreshMs, else the user's global setting.
  useEffect(() => {
    const minutes = getSettings().autoRefreshMin;
    const ms = opts.refreshMs ?? (minutes > 0 ? minutes * 60_000 : 0);
    if (!enabled || !ms) return;
    const t = setInterval(reload, ms);
    return () => clearInterval(t);
  }, [enabled, opts.refreshMs, reload]);

  return { data, error, loading, reload };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useHashRoute(): [string, URLSearchParams, (path: string) => void] {
  const parse = () => {
    const h = window.location.hash.replace(/^#\/?/, "");
    const [path, q = ""] = h.split("?");
    return { path: path || "overview", params: new URLSearchParams(q) };
  };
  const [state, setState] = useState(parse);
  useEffect(() => {
    const on = () => setState(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((p: string) => {
    window.location.hash = `#/${p}`;
  }, []);
  return [state.path, state.params, go];
}

export function navigate(path: string) {
  window.location.hash = `#/${path}`;
}
