import { FloatingPanel } from '../FloatingPanel';

const container = () => document.getElementById('xhrscribe-panel-container');
const pillButton = () => document.getElementById('xhrscribe-minimized-btn')?.shadowRoot?.querySelector('button') ?? null;

describe('FloatingPanel', () => {
  let panel: FloatingPanel;
  beforeEach(() => { panel = new FloatingPanel(); });
  afterEach(() => { document.body.innerHTML = ''; });

  it('opens a titled iframe and closes on the second toggle', () => {
    panel.toggle();
    expect(container()?.querySelector('iframe')?.title).toBe('XHRScribe');
    panel.toggle();
    expect(container()).toBeNull();
  });

  it('keeps the same iframe while minimised, and restores it from a real button', () => {
    panel.show();
    const iframe = container()?.querySelector('iframe');
    panel.minimize();
    expect(container()?.style.display).toBe('none');
    expect(pillButton()?.textContent).toBe('XHRScribe');
    pillButton()?.click();
    expect(container()?.style.display).toBe('block');
    expect(container()?.querySelector('iframe')).toBe(iframe);
    expect(pillButton()).toBeNull();
  });

  it('says in words when a recording is running', () => {
    panel.show();
    panel.minimize();
    panel.setRecording(true);
    expect(pillButton()?.textContent).toBe('Recording');
    expect(pillButton()?.getAttribute('aria-label')).toMatch(/recording/i);
    panel.setRecording(false);
    expect(pillButton()?.textContent).toBe('XHRScribe');
  });
});
