import { RecordingSession } from '@/types';

const IMPORT_LABELS: Record<string, string> = {
  har_import: 'HAR import',
  postman_import: 'Postman import',
  openapi_import: 'OpenAPI import',
  insomnia_import: 'Insomnia import',
  xhrscribe_import: 'Shared bundle',
};

export function isImportedSession(session: RecordingSession): boolean {
  return session.id.startsWith('imported_')
    || Boolean(session.metadata?.source?.includes('_import'))
    || session.metadata?.type === 'imported';
}

export function sessionSource(session: RecordingSession): string {
  if (!isImportedSession(session)) return 'Recorded';
  return IMPORT_LABELS[session.metadata?.source] ?? 'Imported';
}
