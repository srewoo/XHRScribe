import { useEffect, useState } from 'react';
import { Logger } from '@/services/logging/Logger';
import { RecordingSession } from '@/types';
import { plural } from '@/utils/format';

/** How this session's API differs from the last one tests were generated for. */
export function useMaintenanceHints(session?: RecordingSession): string[] {
  const [hints, setHints] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    setHints([]);
    const load = async () => {
      if (!session) return;
      try {
        const { ContractSnapshotService } = await import('@/services/ContractSnapshotService');
        const found = await ContractSnapshotService.getInstance().getMaintenanceHints(session);
        if (!current) return;
        setHints([
          ...(found.newEndpoints.length ? [`${plural(found.newEndpoints.length, 'new endpoint')} without tests`] : []),
          ...(found.changedSchemas.length ? [`Response shape changed: ${found.changedSchemas.join(', ')}`] : []),
          ...(found.removedEndpoints.length ? [`${plural(found.removedEndpoints.length, 'endpoint')} no longer seen`] : []),
        ]);
      } catch (error) {
        Logger.getInstance().warn('Failed to load maintenance hints', { error }, 'useMaintenanceHints');
      }
    };
    void load();
    return () => { current = false; };
    // Keyed by id: renaming a session must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);
  return hints;
}
