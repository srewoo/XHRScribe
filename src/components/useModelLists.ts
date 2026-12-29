import { useCallback, useEffect, useRef, useState } from 'react';
import { connectionKey, fetchModels, ModelList } from '@/services/llm/models';
import { Connection } from '@/services/llm/providers';

export type ModelListState = ModelList | { status: 'loading'; models: ModelList['models'] };

const LOADING: ModelListState = { status: 'loading', models: [] };

/**
 * The models each connection can use. `delay` waits for typing to settle, so a
 * half-typed key isn't sent. Lists are kept per connection, so an answer for an
 * earlier key never shows under a newer one.
 */
export function useModelLists(connections: ReadonlyArray<Connection | undefined>, delay = 0) {
  const [lists, setLists] = useState<Record<string, ModelListState>>({});
  const wanted = new Map(connections.flatMap((connection) => (connection ? [[connectionKey(connection), connection] as const] : [])));
  const latest = useRef(wanted);
  latest.current = wanted;
  const signature = [...wanted.keys()].join('|');

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      latest.current.forEach(async (connection, key) => {
        const list = await fetchModels(connection);
        if (current) setLists((prev) => ({ ...prev, [key]: list }));
      });
    }, delay);
    return () => { current = false; clearTimeout(timer); };
  }, [signature, delay]);

  const reload = useCallback(async (connection: Connection) => {
    const key = connectionKey(connection);
    setLists((prev) => ({ ...prev, [key]: LOADING }));
    const list = await fetchModels(connection, { fresh: true });
    setLists((prev) => ({ ...prev, [key]: list }));
  }, []);

  const listFor = (connection: Connection | undefined): ModelListState | undefined => connection && (lists[connectionKey(connection)] ?? LOADING);
  return { listFor, reload };
}
