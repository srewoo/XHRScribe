import { RecordingSession } from '@/types';
import { downloadText } from '@/utils/download';

const fileStem = (session: RecordingSession) => session.name.replace(/\s+/g, '-');
const headerList = (headers?: Record<string, string>) =>
  Object.entries(headers || {}).map(([name, value]) => ({ name, value }));

export function exportHar(session: RecordingSession): void {
  const har = {
    log: {
      version: '1.2',
      creator: { name: 'XHRScribe', version: '1.0.0' },
      entries: session.requests.map((request) => ({
        request: {
          method: request.method,
          url: request.url,
          headers: headerList(request.requestHeaders),
          postData: request.requestBody ? { text: JSON.stringify(request.requestBody) } : undefined,
        },
        response: {
          status: request.status || 0,
          headers: headerList(request.responseHeaders),
          content: { text: request.responseBody ? JSON.stringify(request.responseBody) : '' },
        },
        startedDateTime: new Date(request.timestamp).toISOString(),
        time: request.duration || 0,
      })),
    },
  };
  downloadText(JSON.stringify(har, null, 2), `${fileStem(session)}.har`, 'application/json');
}

export function exportBundle(session: RecordingSession): void {
  const bundle = { version: '1.0.0', exportedAt: new Date().toISOString(), session };
  downloadText(JSON.stringify(bundle, null, 2), `${fileStem(session)}.xhrscribe`, 'application/json');
}
