import { Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CameraController } from '../../src/camera/CameraController';
import { OverlayLayer } from '../../src/rendering/OverlayLayer';

/**
 * The labels above the 3D view (tooltip, warnings, measurements) are DOM elements. The tests
 * run without a browser, so the few DOM members the layer uses are provided here: an element
 * with a style object, a text and a size that depends on its text (7 px per character, 18 px high).
 */
class FakeElement {
  readonly style: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly attributes: Record<string, string> = {};
  textContent = '';
  parent: FakeElement | null = null;

  get offsetWidth(): number {
    return this.textContent.length * 7 + 16;
  }

  get offsetHeight(): number {
    return 18;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  appendChild(child: FakeElement): void {
    child.parent = this;
    this.children.push(child);
  }

  remove(): void {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
}

/** A camera that looks straight down: one world unit is one pixel, x to the right, z downwards. */
const camera = {
  projectToViewport: (position: Vector3, out: { x: number; y: number; visible: boolean }) => {
    out.x = position.x;
    out.y = position.z;
    out.visible = position.y >= 0;
    return out;
  },
} as unknown as CameraController;

const globals = globalThis as { document?: unknown };
let previousDocument: unknown;
let container: FakeElement;
let layer: OverlayLayer;

beforeEach(() => {
  previousDocument = globals.document;
  globals.document = { createElement: () => new FakeElement() };
  container = new FakeElement();
  layer = new OverlayLayer(container as unknown as HTMLElement);
});

afterEach(() => {
  layer.dispose();
  globals.document = previousDocument;
});

/** Texts of the labels that are shown, in the order of the layer. */
function shown(): string[] {
  const root = container.children[0] as FakeElement;
  return root.children.filter((element) => element.textContent !== '' && element.style.display === 'block').map((element) => element.textContent);
}

const at = (x: number, z: number): Vector3 => new Vector3(x, 0, z);

describe('labels above the 3D view', () => {
  it('shows every label while they have room', () => {
    layer.setLabels('simulation', [
      { id: 'a', text: '8,96 V', position: at(100, 100), tone: 'neutral' },
      { id: 'b', text: '2,02 V', position: at(300, 100), tone: 'neutral' },
      { id: 'c', text: '0 V', position: at(100, 200), tone: 'neutral' },
    ]);
    layer.update(camera);
    expect(shown()).toEqual(['8,96 V', '2,02 V', '0 V']);
    expect(layer.labelCount).toBe(3);
  });

  it('leaves out a label that would cover one already placed, and shows it again when the view is closer', () => {
    const labels = (spacing: number) => [
      { id: 'warning', text: 'Akım sınırı aşıldı', position: at(200, 100), tone: 'warning' as const },
      { id: 'i1', text: '21,1 mA', position: at(200 - spacing, 100), tone: 'neutral' as const },
      { id: 'i2', text: '-21,1 mA', position: at(200 + spacing, 100), tone: 'neutral' as const },
      { id: 'i3', text: '21,1 mA', position: at(200 + spacing + 4, 100), tone: 'neutral' as const },
    ];
    // Zoomed out: the pins are a few pixels apart. The warning is placed first and stays readable.
    layer.setLabels('simulation', labels(10));
    layer.update(camera);
    expect(shown()).toEqual(['Akım sınırı aşıldı']);
    // All labels still exist; they are only not drawn on top of each other.
    expect(layer.labelCount).toBe(4);

    // Closer: the first two measurements are clear of the warning; the third still covers the second.
    layer.setLabels('simulation', labels(160));
    layer.update(camera);
    expect(shown()).toEqual(['Akım sınırı aşıldı', '21,1 mA', '-21,1 mA']);
  });

  it('places the tooltip under the pointer first, whatever group was set first', () => {
    layer.setLabels('simulation', [{ id: 'v', text: '8,96 V', position: at(150, 150), tone: 'neutral' }]);
    layer.setLabels('hover', [{ id: 'hover', text: 'BB1 · a12', position: at(152, 150), tone: 'info' }]);
    layer.update(camera);
    expect(shown()).toEqual(['BB1 · a12']);
    layer.setLabels('hover', []);
    layer.update(camera);
    expect(shown()).toEqual(['8,96 V']);
  });

  it('hides a label whose anchor is not in view and measures a label again when its text changes', () => {
    layer.setLabels('simulation', [
      { id: 'behind', text: '5 V', position: new Vector3(100, -1, 100), tone: 'neutral' },
      { id: 'a', text: '1 V', position: at(100, 100), tone: 'neutral' },
      { id: 'b', text: '2 V', position: at(140, 100), tone: 'neutral' },
    ]);
    layer.update(camera);
    expect(shown()).toEqual(['1 V', '2 V']);
    // The first label grows: it now reaches the second one.
    layer.setLabels('simulation', [
      { id: 'behind', text: '5 V', position: new Vector3(100, -1, 100), tone: 'neutral' },
      { id: 'a', text: '1,234567 V', position: at(100, 100), tone: 'neutral' },
      { id: 'b', text: '2 V', position: at(140, 100), tone: 'neutral' },
    ]);
    layer.update(camera);
    expect(shown()).toEqual(['1,234567 V']);
  });
});
