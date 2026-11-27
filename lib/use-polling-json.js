'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Small polling hook with abort handling and a visibility guard.
 * Keeps the last successful payload while a refresh is failing so the
 * interface can show a "reconnecting" state instead of going blank.
 */
export function usePollingJson(url, intervalMs = 2000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastSuccessAt, setLastSuccessAt] = useState(null);

  const inFlight = useRef(false);
  const mounted = useRef(true);
  const abortRef = useRef(null);

  const load = useCallback(async () => {
    if (inFlight.current) return;

    inFlight.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`The server answered with status ${response.status}.`);
      }

      const payload = await response.json();
      if (!mounted.current) return;

      setData(payload);
      setError(null);
      setLastSuccessAt(Date.now());
      setLoading(false);
    } catch (requestError) {
      if (requestError.name === 'AbortError') return;
      if (!mounted.current) return;

      setError(
        requestError.message || 'Unable to reach the simulation engine.',
      );
      setLoading(false);
    } finally {
      inFlight.current = false;
      abortRef.current = null;
    }
  }, [url]);

  useEffect(() => {
    mounted.current = true;
    void load();

    const timer = setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      void load();
    }, intervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void load();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      mounted.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      abortRef.current?.abort();
    };
  }, [load, intervalMs]);

  return { data, error, loading, lastSuccessAt, refresh: load };
}
