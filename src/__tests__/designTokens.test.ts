import { readFileSync } from 'fs';
import { join } from 'path';
import { ColorMode, colorTokens, ColorTokens } from '../designTokens';

type RGB = [number, number, number];
const hex = (value: string): RGB => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as RGB;
const luminance = (rgb: RGB) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (rgba: string, base: RGB): RGB => {
  const [r, g, b, alpha] = (rgba.match(/[\d.]+/g) ?? []).map(Number);
  return [r, g, b].map((v, i) => v * alpha + base[i] * (1 - alpha)) as RGB;
};

const SURFACES = ['canvas', 'surface', 'raised'] as const;
const TEXT = ['ink', 'inkMuted', 'accent', 'success', 'warning', 'error', 'info'] as const;

describe.each<ColorMode>(['light', 'dark'])('%s palette contrast', (mode) => {
  const c: ColorTokens = colorTokens[mode];

  it.each(SURFACES.flatMap((s) => TEXT.map((t) => [t, s] as const)))('%s text on %s holds 4.5:1', (text, surface) => {
    expect(contrast(hex(c[text]), hex(c[surface]))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SURFACES)('control boundary on %s holds 3:1', (surface) => {
    expect(contrast(hex(c.controlLine), hex(c[surface]))).toBeGreaterThanOrEqual(3);
  });

  it('button labels hold 4.5:1, including on hover', () => {
    expect(contrast(hex(c.onAccent), hex(c.accent))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(c.onAccent), hex(c.accentHover))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(c.onError), hex(c.error))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(c.onError), hex(c.errorHover))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['hover', 'selected'] as const)('text on a %s row holds 4.5:1', (state) => {
    SURFACES.forEach((surface) => {
      expect(contrast(hex(c.inkMuted), over(c[state], hex(c[surface])))).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe.each(['help.html', 'privacy-policy.html'])('%s', (file) => {
  it('uses the same colours as the app', () => {
    const html = readFileSync(join(__dirname, '../..', file), 'utf8');
    (['light', 'dark'] as const).forEach((mode) => {
      const c = colorTokens[mode];
      [c.canvas, c.raised, c.ink, c.inkMuted, c.hairline, c.accent, c.warning].forEach((value) => expect(html).toContain(value));
    });
  });
});
