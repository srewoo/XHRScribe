import { zip } from '../zip';

it('writes entries, checksums and an index', () => {
  const bytes = zip({ 'a.txt': '123456789', 'dir/é.txt': '' }, new Date(2026, 0, 2, 3, 4, 6));
  const view = new DataView(bytes.buffer);
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  // The published CRC-32 check value for "123456789".
  expect(view.getUint32(14, true)).toBe(0xcbf43926);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(2);
  expect(view.getUint32(view.getUint32(end + 16, true), true)).toBe(0x02014b50);
});
