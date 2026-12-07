import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api, type Progress } from './api.ts';

// ---------- hash router ----------
const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [path, query = ''] = (hash.replace(/^#/, '') || '/').split('?');
  return { path, params: new URLSearchParams(query), parts: path.split('/').filter(Boolean) };
}
export const navigate = (to: string) => {
  window.location.hash = to;
};

// ---------- progress ----------
interface Ctx {
  progress: Progress | null;
  error: string | null;
  refresh: () => Promise<void>;
  setProgress: (p: Progress) => void;
}
const ProgressCtx = createContext<Ctx>(null!);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      setProgress(await api.progress());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return <ProgressCtx.Provider value={{ progress, error, refresh, setProgress }}>{children}</ProgressCtx.Provider>;
}
export const useProgress = () => useContext(ProgressCtx);
