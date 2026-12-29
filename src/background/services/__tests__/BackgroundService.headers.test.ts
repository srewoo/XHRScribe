/** Chrome may announce a request's real headers before or after the request itself. */
import { BackgroundService } from '../BackgroundService';
import { RecordingSession } from '@/types';

const TAB = 77;
const bs = BackgroundService.getInstance() as any;
const url = 'https://api.example.test/api/users';
const announce = (requestId: string) => ({ requestId, request: { url, method: 'GET', headers: { Accept: 'application/json' } }, timestamp: 1, type: 'Fetch', initiator: {} });

function record(): RecordingSession {
  return { id: 's', name: 'T', startTime: 0, tabId: TAB, url, status: 'recording', requests: [] };
}

describe('header events in any order', () => {
  beforeEach(() => { bs.scheduleSessionSnapshot = jest.fn(); bs.earlyRequestHeaders.clear(); });

  it.each(['before', 'after'])('keeps request headers that arrive %s the request', (order) => {
    const session = record();
    const extra = () => bs.handleRequestExtraInfo(session, { requestId: 'r', headers: { Authorization: 'Bearer x' } });
    if (order === 'before') extra();
    bs.handleRequestWillBeSent(session, announce('r'));
    if (order === 'after') extra();
    expect(session.requests[0].requestHeaders).toEqual({ Accept: 'application/json', Authorization: 'Bearer x' });
    expect(bs.earlyRequestHeaders.size).toBe(0);
  });

  it.each(['before', 'after'])('keeps response headers that arrive %s the response', (order) => {
    const session = record();
    bs.handleRequestWillBeSent(session, announce('r'));
    const extra = () => bs.handleResponseExtraInfo(session, { requestId: 'r', headers: { 'Set-Cookie': 'sid=1' } });
    if (order === 'before') extra();
    bs.handleResponseReceived(session, { requestId: 'r', response: { status: 200, headers: { 'Content-Type': 'application/json' } }, timestamp: 2 });
    if (order === 'after') extra();
    expect(session.requests[0].responseHeaders).toEqual({ 'Content-Type': 'application/json', 'Set-Cookie': 'sid=1' });
  });

  it('holds a bounded number of early headers', () => {
    for (let i = 0; i < 500; i += 1) bs.handleRequestExtraInfo(record(), { requestId: `r${i}`, headers: {} });
    expect(bs.earlyRequestHeaders.size).toBe(200);
    expect(bs.earlyRequestHeaders.has('r499')).toBe(true);
  });
});

it('masks credentials in imported sessions before storing them', async () => {
  const saveSession = jest.fn().mockResolvedValue(undefined);
  bs.storageService = { ...bs.storageService, saveSession, getSettings: jest.fn().mockResolvedValue({ dataMasking: { enabled: true, customPatterns: [] } }) };
  bs.getSettings = () => bs.storageService.getSettings();
  const payload = { ...record(), requests: [{ id: '1', url, method: 'POST', type: 'XHR', timestamp: 0, requestHeaders: { authorization: 'Bearer live-token-123' }, requestBody: '{"password":"hunter2"}' }] };
  const sendResponse = jest.fn();
  await bs.handleMessage({ type: 'IMPORT_SESSION', payload }, {}, sendResponse);
  expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  expect(JSON.stringify(saveSession.mock.calls)).not.toMatch(/live-token-123|hunter2/);
});
