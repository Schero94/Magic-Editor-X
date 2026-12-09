import { useCallback, useEffect, useState } from 'react';
import { useFetchClient } from '../../utils/fetch-client';

/**
 * Loads one admin GET route (2.26) and keeps the last answer while a new one loads.
 *
 * Each effect aborts its own request on cleanup (StrictMode mounts twice; Strapi's fetch client
 * reads its unmount signal only after an await), so a route is requested once per change.
 * @param {string} path - Admin API path.
 * @param {{ enabled: boolean, params?: Record<string, string|number> }} options - Whether to load
 *   (RBAC) and the query parameters.
 * @returns {{ status: 'idle'|'loading'|'ready'|'error', data: object|null, reload: () => void }} State.
 */
export const useAdminGet = (path, { enabled, params }) => {
  const { get } = useFetchClient();
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, failed: false });
  const paramsKey = JSON.stringify(params || {});
  const key = `${path}|${paramsKey}|${nonce}`;

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    get(path, { params: JSON.parse(paramsKey), signal: controller.signal }).then(
      ({ data }) => {
        if (!controller.signal.aborted) setResult({ key, data: (data && data.data) || null, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult((current) => ({ ...current, key, failed: true }));
      }
    );
    return () => controller.abort();
  }, [enabled, get, key, path, paramsKey]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const status = !enabled ? 'idle' : result.key !== key ? 'loading' : result.failed ? 'error' : 'ready';
  return { status, data: result.data, reload };
};

export default useAdminGet;
