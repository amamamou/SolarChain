'use client';

import { createContext, useContext, useMemo } from 'react';
import { usePollingJson } from '@/lib/use-polling-json';

const LiveContext = createContext(null);

export function LiveProvider({ children }) {
  const { data, error, loading, lastSuccessAt, refresh } = usePollingJson(
    '/api/state',
    2000,
  );

  const value = useMemo(
    () => ({ data, error, loading, lastSuccessAt, refresh }),
    [data, error, loading, lastSuccessAt, refresh],
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive() {
  const context = useContext(LiveContext);

  if (!context) {
    throw new Error('useLive must be used inside a LiveProvider.');
  }

  return context;
}
