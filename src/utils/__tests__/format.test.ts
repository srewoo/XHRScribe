import { formatBytes, formatClock, formatDuration, hostOf, pathOf, plural } from '../format';

describe('format helpers', () => {
  it.each([[undefined, '0 ms'], [-5, '0 ms'], [88.4, '88 ms'], [12841, '12.8 s']])('formats a duration of %s', (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
  it.each([[0, '0:00'], [83000, '1:23'], [3_723_000, '1:02:03']])('formats a clock of %s ms', (ms, expected) => {
    expect(formatClock(ms)).toBe(expected);
  });
  it.each([[512, '512 B'], [1536, '1.5 KB'], [5 * 1024 * 1024, '5.0 MB']])('formats %s bytes', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
  it('gives no host for the placeholder URL of an imported session', () => {
    expect(hostOf('imported')).toBeUndefined();
    expect(hostOf(undefined)).toBeUndefined();
    expect(hostOf('https://api.example.com/v1')).toBe('api.example.com');
  });
  it('keeps an unparseable path as it is', () => {
    expect(pathOf('https://a.com/x?y=1')).toBe('/x?y=1');
    expect(pathOf('not a url')).toBe('not a url');
  });
  it('agrees in number', () => {
    expect(plural(1, 'request')).toBe('1 request');
    expect(plural(0, 'request')).toBe('0 requests');
  });
});
