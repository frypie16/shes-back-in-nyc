import { useCallback, useEffect, useState } from 'react';
import { ApiFailure } from './api';

export interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Replace the data with what a mutation returned. */
  set: (next: T) => void;
  /** Run a mutation, swap in its result, and surface any failure. */
  run: (action: () => Promise<T>) => Promise<void>;
  reload: () => void;
  clearError: () => void;
}

/**
 * Every endpoint that changes something returns the full refreshed payload, so
 * a mutation is just "swap the data" — no cache to invalidate.
 */
export function useResource<T>(load: () => Promise<T>, key: string): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    load()
      .then((result) => {
        if (live) {
          setData(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof ApiFailure ? err.message : 'something went wrong');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
    // `key` identifies what is being loaded; `load` is re-created every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);

  const run = useCallback(async (action: () => Promise<T>) => {
    setError(null);
    try {
      setData(await action());
    } catch (err: unknown) {
      setError(err instanceof ApiFailure ? err.message : 'something went wrong');
    }
  }, []);

  return {
    data,
    error,
    loading,
    set: setData,
    run,
    reload: () => setNonce((n) => n + 1),
    clearError: () => setError(null),
  };
}
