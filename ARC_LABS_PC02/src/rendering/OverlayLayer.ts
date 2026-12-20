import type { Vector3 } from 'three';
import type { CameraController } from '../camera/CameraController';
import { LAB_COLORS } from './LabEnvironment';

/**
 * Lightweight DOM layer above the canvas for text that must stay crisp: connection point
 * tooltips, simulation warnings, measurement indicators and the selection rectangle.
 *
 * All styling is applied through the CSSOM (no injected style sheets, no innerHTML), so the
 * layer works under a strict Content-Security-Policy and can display externally supplied
 * text safely.
 */

export type LabelTone = 'neutral' | 'info' | 'ok' | 'warning' | 'error';

export interface OverlayLabel {
  id: string;
  text: string;
  /** World position the label is anchored to. */
  position: Vector3;
  tone: LabelTone;
  /** Vertical offset in CSS pixels (positive = above the anchor). */
  offsetPx?: number;
}

const TONE_BORDER: Readonly<Record<LabelTone, string>> = {
  neutral: 'rgba(255, 255, 255, 0.16)',
  info: LAB_COLORS.accent,
  ok: LAB_COLORS.ok,
  warning: '#e0a030',
  error: LAB_COLORS.bad,
};

interface LabelElement {
  element: HTMLDivElement;
  label: OverlayLabel;
}

export class OverlayLayer {
  readonly root: HTMLDivElement;
  private readonly marquee: HTMLDivElement;
  private readonly groups = new Map<string, LabelElement[]>();
  private readonly projected = { x: 0, y: 0, visible: false };

  constructor(private readonly container: HTMLElement) {
    const root = document.createElement('div');
    root.setAttribute('data-notreda-engine3d', 'overlay');
    const style = root.style;
    style.position = 'absolute';
    style.left = '0';
    style.top = '0';
    style.right = '0';
    style.bottom = '0';
    style.overflow = 'hidden';
    style.pointerEvents = 'none';
    style.userSelect = 'none';
    this.root = root;

    const marquee = document.createElement('div');
    marquee.style.position = 'absolute';
    marquee.style.display = 'none';
    marquee.style.border = `1px solid ${LAB_COLORS.accent}`;
    marquee.style.background = 'rgba(77, 163, 255, 0.12)';
    marquee.style.boxSizing = 'border-box';
    root.appendChild(marquee);
    this.marquee = marquee;

    container.appendChild(root);
  }

  /** Replaces the labels of one named group (for example "hover" or "simulation"). */
  setLabels(group: string, labels: readonly OverlayLabel[]): void {
    const existing = this.groups.get(group) ?? [];
    while (existing.length > labels.length) {
      (existing.pop() as LabelElement).element.remove();
    }
    labels.forEach((label, index) => {
      let entry = existing[index];
      if (!entry) {
        const element = document.createElement('div');
        const style = element.style;
        style.position = 'absolute';
        style.left = '0';
        style.top = '0';
        style.padding = '2px 7px';
        style.font = '500 11px/1.35 "Segoe UI", system-ui, sans-serif';
        style.color = '#e8ecf1';
        style.background = 'rgba(19, 21, 25, 0.9)';
        style.borderRadius = '4px';
        style.borderWidth = '1px';
        style.borderStyle = 'solid';
        style.whiteSpace = 'nowrap';
        style.willChange = 'transform';
        this.root.appendChild(element);
        entry = { element, label };
        existing[index] = entry;
      }
      entry.label = { ...label, position: label.position.clone() };
      entry.element.textContent = label.text;
      entry.element.style.borderColor = TONE_BORDER[label.tone];
    });
    if (existing.length > 0) {
      this.groups.set(group, existing);
    } else {
      this.groups.delete(group);
    }
  }

  /** Shows the selection rectangle (viewport CSS pixels) or hides it with null. */
  setMarquee(rect: { left: number; top: number; right: number; bottom: number } | null): void {
    const style = this.marquee.style;
    if (!rect) {
      style.display = 'none';
      return;
    }
    style.display = 'block';
    style.left = `${Math.min(rect.left, rect.right)}px`;
    style.top = `${Math.min(rect.top, rect.bottom)}px`;
    style.width = `${Math.abs(rect.right - rect.left)}px`;
    style.height = `${Math.abs(rect.bottom - rect.top)}px`;
  }

  get labelCount(): number {
    let count = 0;
    for (const group of this.groups.values()) {
      count += group.length;
    }
    return count;
  }

  /** Repositions all labels for the current camera. Call after rendering a frame. */
  update(camera: CameraController): void {
    for (const group of this.groups.values()) {
      for (const { element, label } of group) {
        const screen = camera.projectToViewport(label.position, this.projected);
        if (!screen.visible) {
          element.style.display = 'none';
          continue;
        }
        element.style.display = 'block';
        const offset = label.offsetPx ?? 14;
        element.style.transform = `translate(${Math.round(screen.x)}px, ${Math.round(screen.y - offset)}px) translate(-50%, -100%)`;
      }
    }
  }

  dispose(): void {
    this.root.remove();
    this.groups.clear();
    void this.container;
  }
}
