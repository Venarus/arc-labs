import type { MessageLevel } from '../../interaction/types';

/**
 * One line of feedback at the lower edge of a viewport: why a pin cannot be used, why a part
 * cannot be placed here, that a change was rejected. The newest message replaces the previous
 * one and fades after a few seconds.
 *
 * Styled through the CSSOM and filled through `textContent`, so it needs no style sheet, works
 * under a Content-Security-Policy without inline styles and can show any text safely.
 */

const BORDER: Readonly<Record<MessageLevel, string>> = {
  info: 'rgba(255, 255, 255, 0.18)',
  warning: '#e0a030',
  error: '#f0554f',
};

const DURATION_MS: Readonly<Record<MessageLevel, number>> = {
  info: 3000,
  warning: 4500,
  error: 7000,
};

export class ViewportToast {
  readonly element: HTMLDivElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    const element = container.ownerDocument.createElement('div');
    element.setAttribute('data-notreda-engine3d', 'message');
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    const style = element.style;
    style.position = 'absolute';
    style.left = '50%';
    style.bottom = '14px';
    style.transform = 'translateX(-50%)';
    style.maxWidth = 'min(72%, 560px)';
    style.padding = '6px 12px';
    style.font = '500 12px/1.4 "Segoe UI", system-ui, sans-serif';
    style.color = '#e8ecf1';
    style.background = 'rgba(19, 21, 25, 0.94)';
    style.borderWidth = '1px';
    style.borderStyle = 'solid';
    style.borderRadius = '6px';
    style.textAlign = 'center';
    style.pointerEvents = 'none';
    style.userSelect = 'none';
    style.zIndex = '4';
    style.display = 'none';
    container.appendChild(element);
    this.element = element;
  }

  show(text: string, level: MessageLevel): void {
    const { element } = this;
    element.textContent = text;
    element.setAttribute('data-level', level);
    element.style.borderColor = BORDER[level];
    element.style.display = 'block';
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => this.hide(), DURATION_MS[level]);
  }

  hide(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.element.style.display = 'none';
    this.element.textContent = '';
  }

  dispose(): void {
    this.hide();
    this.element.remove();
  }
}
