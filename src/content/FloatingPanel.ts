import { colorTokens, ColorTokens, fontFamily, fontWeight, layout, motion, radius, SPACE_UNIT, target, typeScale } from '@/designTokens';

const TOP_LAYER = '2147483647';

const mediaMatches = (query: string): boolean => window.matchMedia?.(query).matches ?? false;

function currentColors(): ColorTokens {
  return colorTokens[mediaMatches('(prefers-color-scheme: dark)') ? 'dark' : 'light'];
}

const panelWidth = (px: number): string => `min(${px}px, 100vw)`;

/** The host page's own CSS must not leak into our elements. */
function applyStyles(element: HTMLElement, styles: Partial<CSSStyleDeclaration>): void {
  element.style.cssText = 'all: initial;';
  Object.assign(element.style, styles);
}

/** Hosts the extension UI in an iframe docked to the right of the page. */
export class FloatingPanel {
  private container: HTMLDivElement | null = null;
  private pill: HTMLDivElement | null = null;
  private isMaximized = false;
  private isRecording = false;
  private isHidden = false; // true when minimized (container hidden but alive)

  toggle(): void {
    if (this.isHidden) this.restore();
    else if (this.container) this.close();
    else this.show();
  }

  show(): void {
    if (this.container) return;
    this.removePill();
    const colors = currentColors();

    const container = document.createElement('div');
    container.id = 'xhrscribe-panel-container';
    applyStyles(container, {
      position: 'fixed',
      top: '0',
      right: '0',
      width: panelWidth(layout.panelWidth),
      height: '100vh',
      zIndex: TOP_LAYER,
      display: 'block',
      boxShadow: colors.overlayShadow,
      transition: mediaMatches('(prefers-reduced-motion: reduce)') ? 'none' : `width ${motion.duration}ms ${motion.easing}`,
    });

    const iframe = document.createElement('iframe');
    iframe.src = chrome.runtime.getURL('popup.html');
    iframe.id = 'xhrscribe-iframe';
    iframe.title = 'XHRScribe';
    iframe.allow = 'clipboard-write';
    applyStyles(iframe, { display: 'block', width: '100%', height: '100%', border: 'none', background: colors.canvas });

    container.appendChild(iframe);
    document.body.appendChild(container);
    this.container = container;
    this.isMaximized = false;
    this.isHidden = false;
  }

  /** Hides rather than removes the container, which keeps the iframe's state. */
  minimize(): void {
    if (this.container) {
      this.container.style.display = 'none';
      this.isHidden = true;
    }
    this.showPill();
  }

  maximize(): void {
    if (!this.container) return;
    this.isMaximized = !this.isMaximized;
    this.container.style.width = panelWidth(this.isMaximized ? layout.panelWidthExpanded : layout.panelWidth);
  }

  close(): void {
    this.container?.remove();
    this.container = null;
    this.isHidden = false;
    this.removePill();
  }

  restore(): void {
    this.removePill();
    if (this.container && this.isHidden) {
      this.container.style.display = 'block';
      this.isHidden = false;
    } else {
      this.show();
    }
  }

  setRecording(recording: boolean): void {
    this.isRecording = recording;
    if (this.pill) {
      this.removePill();
      this.showPill();
    }
  }

  private showPill(): void {
    if (this.pill) return;
    const host = document.createElement('div');
    host.id = 'xhrscribe-minimized-btn';
    applyStyles(host, { position: 'fixed', bottom: `${SPACE_UNIT * 2}px`, right: `${SPACE_UNIT * 2}px`, zIndex: TOP_LAYER });
    host.attachShadow({ mode: 'open' }).append(...this.pillContent(currentColors()));
    document.body.appendChild(host);
    this.pill = host;
  }

  private pillContent(colors: ColorTokens): HTMLElement[] {
    const interaction = document.createElement('style');
    interaction.textContent = `button:hover { background: ${colors.raised} !important; }
      button:focus-visible { outline: 2px solid ${colors.accent} !important; outline-offset: 2px; }`;

    const button = document.createElement('button');
    button.type = 'button';
    applyStyles(button, {
      display: 'flex',
      alignItems: 'center',
      gap: `${SPACE_UNIT}px`,
      boxSizing: 'border-box',
      minHeight: `${target.touch}px`,
      padding: `0 ${SPACE_UNIT * 2}px`,
      border: `1px solid ${colors.controlLine}`,
      borderRadius: `${radius.control}px`,
      background: colors.surface,
      boxShadow: colors.overlayShadow,
      color: colors.ink,
      cursor: 'pointer',
      font: `${fontWeight.strong} ${typeScale.sm}px ${fontFamily.sans}`,
    });
    button.setAttribute('aria-label', this.isRecording ? 'XHRScribe is recording. Open panel' : 'Open XHRScribe');
    if (this.isRecording) button.append(this.recordingMark(colors));
    button.append(this.isRecording ? 'Recording' : 'XHRScribe');
    button.addEventListener('click', () => this.restore());
    return [interaction, button];
  }

  private recordingMark(colors: ColorTokens): HTMLElement {
    const mark = document.createElement('span');
    applyStyles(mark, { width: `${SPACE_UNIT}px`, height: `${SPACE_UNIT}px`, borderRadius: '50%', background: colors.error });
    return mark;
  }

  private removePill(): void {
    this.pill?.remove();
    this.pill = null;
  }
}
