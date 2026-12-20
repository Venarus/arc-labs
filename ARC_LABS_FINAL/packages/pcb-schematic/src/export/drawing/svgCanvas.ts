/**
 * A Canvas 2D context that writes SVG.
 *
 * The schematic and PCB renderers of the editors draw into it unchanged, so an exported drawing
 * is drawn by the same code as the screen (with a print theme). Like a canvas, every point is
 * transformed by the current matrix when it is added to the path; the SVG therefore holds plain
 * absolute paths in page units. Text stays text (selectable in the SVG and in a PDF made from
 * it). Paint that is fully transparent is not written at all.
 */
import type { Canvas2D } from '../../shared/theme';

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const TAU = Math.PI * 2;

function multiply(m: Matrix, n: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m;
  const [a2, b2, c2, d2, e2, f2] = n;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Number as written in the SVG: at most two decimals, no "-0". */
export function svgNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) || rounded === 0 ? '0' : String(rounded);
}

/** Text for an XML text node or attribute; characters XML 1.0 does not allow are dropped. */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface Paint {
  /** "#rrggbb" or a colour name. */
  color: string;
  alpha: number;
}

const NAMED_TRANSPARENT = new Set(['transparent', 'none', '']);

/** Reads a CSS colour of the forms the renderers use: #rgb, #rrggbb, #rrggbbaa, rgb(), rgba(). */
export function parseColor(value: unknown): Paint {
  if (typeof value !== 'string') return { color: '#000000', alpha: 1 };
  const text = value.trim().toLowerCase();
  if (NAMED_TRANSPARENT.has(text)) return { color: '#000000', alpha: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text);
  if (hex) {
    const digits = hex[1] as string;
    if (digits.length === 3) return { color: `#${[...digits].map((digit) => digit + digit).join('')}`, alpha: 1 };
    return { color: `#${digits.slice(0, 6)}`, alpha: digits.length === 8 ? Number.parseInt(digits.slice(6), 16) / 255 : 1 };
  }
  const functional = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(text);
  if (functional) {
    const channel = (index: number): string =>
      Math.max(0, Math.min(255, Math.round(Number(functional[index])))).toString(16).padStart(2, '0');
    const alpha = functional[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(functional[4])));
    return { color: `#${channel(1)}${channel(2)}${channel(3)}`, alpha };
  }
  return { color: text, alpha: 1 };
}

interface State {
  matrix: Matrix;
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
  dash: number[];
}

const DEFAULT_FONT = '10px sans-serif';

function defaultState(): State {
  return {
    matrix: [...IDENTITY],
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: DEFAULT_FONT,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    dash: [],
  };
}

/** Size and family of a CSS font shorthand such as `1.8px "Segoe UI", sans-serif`. */
export function parseFont(font: string): { size: number; family: string; weight: string | null; style: string | null } {
  const match = /^\s*((?:(?:italic|oblique|normal|bold|bolder|lighter|[1-9]00)\s+)*)([\d.]+)px(?:\/[\d.]+(?:px)?)?\s+(.+)$/i.exec(font);
  if (!match) return { size: 10, family: 'sans-serif', weight: null, style: null };
  const modifiers = (match[1] ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const weight = modifiers.find((entry) => /^(bold|bolder|lighter|[1-9]00)$/.test(entry)) ?? null;
  const style = modifiers.find((entry) => entry === 'italic' || entry === 'oblique') ?? null;
  return { size: Number(match[2]), family: (match[3] as string).trim(), weight, style };
}

/** Vertical shift of a text line, in em, from its alphabetic baseline to the canvas baseline. */
const BASELINE_SHIFT: Record<CanvasTextBaseline, number> = {
  alphabetic: 0,
  ideographic: -0.2,
  bottom: -0.2,
  top: 0.8,
  hanging: 0.75,
  middle: 0.32,
};

const ANCHOR: Record<CanvasTextAlign, string> = { left: 'start', start: 'start', center: 'middle', right: 'end', end: 'end' };

export interface SvgCanvasOptions {
  /** Size of the drawing surface in SVG units (the renderers' `width`/`height`). */
  width: number;
  height: number;
  /**
   * The renderers paint the whole canvas with the background colour first. A drawing has its own
   * paper, so a fill that covers the whole surface at the identity transform is left out.
   */
  ignoreFullCanvasFill?: boolean;
}

/** Counters of what was written, for the tests and the export report. */
export interface SvgCanvasStats {
  paths: number;
  rects: number;
  texts: number;
  skippedTransparent: number;
}

export class SvgCanvas implements Canvas2D {
  private state: State = defaultState();
  private readonly stack: State[] = [];
  private path: string[] = [];
  private current: [number, number] | null = null;
  private subpathStart: [number, number] | null = null;
  private readonly body: string[] = [];
  private openGroups = 0;
  readonly stats: SvgCanvasStats = { paths: 0, rects: 0, texts: 0, skippedTransparent: 0 };

  constructor(private readonly options: SvgCanvasOptions) {}

  /* ------------------------------ state ------------------------------ */

  get strokeStyle(): string {
    return this.state.strokeStyle;
  }
  set strokeStyle(value: string | CanvasGradient | CanvasPattern) {
    if (typeof value === 'string') this.state.strokeStyle = value;
  }
  get fillStyle(): string {
    return this.state.fillStyle;
  }
  set fillStyle(value: string | CanvasGradient | CanvasPattern) {
    if (typeof value === 'string') this.state.fillStyle = value;
  }
  get lineWidth(): number {
    return this.state.lineWidth;
  }
  set lineWidth(value: number) {
    if (Number.isFinite(value) && value > 0) this.state.lineWidth = value;
  }
  get lineCap(): CanvasLineCap {
    return this.state.lineCap;
  }
  set lineCap(value: CanvasLineCap) {
    this.state.lineCap = value;
  }
  get lineJoin(): CanvasLineJoin {
    return this.state.lineJoin;
  }
  set lineJoin(value: CanvasLineJoin) {
    this.state.lineJoin = value;
  }
  get font(): string {
    return this.state.font;
  }
  set font(value: string) {
    this.state.font = value;
  }
  get textAlign(): CanvasTextAlign {
    return this.state.textAlign;
  }
  set textAlign(value: CanvasTextAlign) {
    this.state.textAlign = value;
  }
  get textBaseline(): CanvasTextBaseline {
    return this.state.textBaseline;
  }
  set textBaseline(value: CanvasTextBaseline) {
    this.state.textBaseline = value;
  }
  get globalAlpha(): number {
    return this.state.globalAlpha;
  }
  set globalAlpha(value: number) {
    if (Number.isFinite(value) && value >= 0 && value <= 1) this.state.globalAlpha = value;
  }

  save(): void {
    this.stack.push({ ...this.state, matrix: [...this.state.matrix], dash: [...this.state.dash] });
  }

  restore(): void {
    const previous = this.stack.pop();
    if (previous) this.state = previous;
  }

  setLineDash(segments: number[] | Iterable<number>): void {
    const values = [...segments].filter((value) => Number.isFinite(value) && value >= 0);
    this.state.dash = values.length % 2 === 1 ? [...values, ...values] : values;
  }

  /* ---------------------------- transform ---------------------------- */

  setTransform(a?: number | DOMMatrix2DInit, b?: number, c?: number, d?: number, e?: number, f?: number): void {
    if (typeof a === 'number') {
      this.state.matrix = [a, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0];
    } else {
      const init = a ?? {};
      this.state.matrix = [init.a ?? init.m11 ?? 1, init.b ?? init.m12 ?? 0, init.c ?? init.m21 ?? 0, init.d ?? init.m22 ?? 1, init.e ?? init.m41 ?? 0, init.f ?? init.m42 ?? 0];
    }
  }

  translate(x: number, y: number): void {
    this.state.matrix = multiply(this.state.matrix, [1, 0, 0, 1, x, y]);
  }

  rotate(angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.state.matrix = multiply(this.state.matrix, [cos, sin, -sin, cos, 0, 0]);
  }

  scale(x: number, y: number): void {
    this.state.matrix = multiply(this.state.matrix, [x, 0, 0, y, 0, 0]);
  }

  /** Length scale of the current matrix (exact for the similarity transforms the renderers use). */
  private lengthScale(): number {
    const [a, b, c, d] = this.state.matrix;
    return Math.sqrt(Math.abs(a * d - b * c));
  }

  /** True when the current matrix keeps circles circular (rotation, uniform scale, mirror). */
  private isSimilarity(): boolean {
    const [a, b, c, d] = this.state.matrix;
    const tolerance = 1e-9 * Math.max(1, a * a + b * b);
    return Math.abs(a * a + b * b - (c * c + d * d)) <= tolerance && Math.abs(a * c + b * d) <= tolerance;
  }

  /* ------------------------------- path ------------------------------ */

  beginPath(): void {
    this.path = [];
    this.current = null;
    this.subpathStart = null;
  }

  closePath(): void {
    if (this.path.length === 0 || !this.subpathStart) return;
    this.path.push('Z');
    this.current = this.subpathStart;
  }

  moveTo(x: number, y: number): void {
    const point = apply(this.state.matrix, x, y);
    this.path.push(`M${svgNumber(point[0])} ${svgNumber(point[1])}`);
    this.current = point;
    this.subpathStart = point;
  }

  lineTo(x: number, y: number): void {
    if (!this.current) {
      this.moveTo(x, y);
      return;
    }
    const point = apply(this.state.matrix, x, y);
    this.path.push(`L${svgNumber(point[0])} ${svgNumber(point[1])}`);
    this.current = point;
  }

  rect(x: number, y: number, width: number, height: number): void {
    const corners = [apply(this.state.matrix, x, y), apply(this.state.matrix, x + width, y), apply(this.state.matrix, x + width, y + height), apply(this.state.matrix, x, y + height)];
    this.path.push(`M${corners.map((corner) => `${svgNumber(corner[0])} ${svgNumber(corner[1])}`).join(' L')} Z`);
    this.current = corners[0] as [number, number];
    this.subpathStart = this.current;
  }

  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise = false): void {
    if (!(radius >= 0)) return;
    const full = counterclockwise ? startAngle - endAngle >= TAU : endAngle - startAngle >= TAU;
    let sweep = counterclockwise ? startAngle - endAngle : endAngle - startAngle;
    sweep = full ? TAU : ((sweep % TAU) + TAU) % TAU;
    const at = (angle: number): [number, number] => apply(this.state.matrix, x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    const start = at(startAngle);
    if (this.current) this.path.push(`L${svgNumber(start[0])} ${svgNumber(start[1])}`);
    else {
      this.path.push(`M${svgNumber(start[0])} ${svgNumber(start[1])}`);
      this.subpathStart = start;
    }
    this.current = start;
    if (sweep === 0 || radius === 0) return;
    const direction = counterclockwise ? -1 : 1;
    if (!this.isSimilarity()) {
      // A distorted circle: written as short line segments.
      const steps = Math.max(8, Math.ceil((sweep / TAU) * 64));
      for (let step = 1; step <= steps; step += 1) {
        const point = at(startAngle + (direction * sweep * step) / steps);
        this.path.push(`L${svgNumber(point[0])} ${svgNumber(point[1])}`);
        this.current = point;
      }
      return;
    }
    const [a, b, c, d] = this.state.matrix;
    const mirrored = a * d - b * c < 0;
    const sweepFlag = (counterclockwise ? 0 : 1) ^ (mirrored ? 1 : 0);
    const r = svgNumber(radius * this.lengthScale());
    const segment = (to: number, large: boolean): void => {
      const point = at(to);
      this.path.push(`A${r} ${r} 0 ${large ? 1 : 0} ${sweepFlag} ${svgNumber(point[0])} ${svgNumber(point[1])}`);
      this.current = point;
    };
    if (full) {
      // An SVG arc cannot end where it starts: two halves.
      segment(startAngle + direction * Math.PI, false);
      segment(startAngle + direction * TAU, false);
    } else {
      segment(startAngle + direction * sweep, sweep > Math.PI);
    }
  }

  /* ------------------------------ paint ------------------------------ */

  private paintAttributes(kind: 'fill' | 'stroke', style: string): string | null {
    const paint = parseColor(style);
    const opacity = paint.alpha * this.state.globalAlpha;
    if (opacity <= 0) {
      this.stats.skippedTransparent += 1;
      return null;
    }
    const rounded = Math.round(opacity * 1000) / 1000;
    return `${kind}="${escapeXml(paint.color)}"${rounded < 1 ? ` ${kind}-opacity="${rounded}"` : ''}`;
  }

  private strokeAttributes(): string | null {
    const paint = this.paintAttributes('stroke', this.state.strokeStyle);
    if (!paint) return null;
    const scale = this.lengthScale();
    let attributes = `fill="none" ${paint} stroke-width="${svgNumber(Math.max(0.01, this.state.lineWidth * scale))}"`;
    if (this.state.lineCap !== 'butt') attributes += ` stroke-linecap="${this.state.lineCap}"`;
    if (this.state.lineJoin !== 'miter') attributes += ` stroke-linejoin="${this.state.lineJoin}"`;
    if (this.state.dash.length > 0 && this.state.dash.some((value) => value > 0)) {
      attributes += ` stroke-dasharray="${this.state.dash.map((value) => svgNumber(value * scale)).join(' ')}"`;
    }
    return attributes;
  }

  stroke(path?: Path2D): void {
    if (path !== undefined || this.path.length === 0) return;
    const attributes = this.strokeAttributes();
    if (!attributes) return;
    this.body.push(`<path d="${this.path.join(' ')}" ${attributes}/>`);
    this.stats.paths += 1;
  }

  fill(ruleOrPath?: CanvasFillRule | Path2D, rule?: CanvasFillRule): void {
    if (typeof ruleOrPath === 'object' || this.path.length === 0) return;
    const fillRule = ruleOrPath ?? rule ?? 'nonzero';
    const paint = this.paintAttributes('fill', this.state.fillStyle);
    if (!paint) return;
    this.body.push(`<path d="${this.path.join(' ')}" ${paint}${fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''}/>`);
    this.stats.paths += 1;
  }

  /** Corners of a rectangle in page units; null when the matrix rotates or shears it. */
  private axisAlignedRect(x: number, y: number, width: number, height: number): { x: number; y: number; width: number; height: number } | null {
    const [, b, c] = this.state.matrix;
    if (Math.abs(b) > 1e-12 || Math.abs(c) > 1e-12) return null;
    const [x1, y1] = apply(this.state.matrix, x, y);
    const [x2, y2] = apply(this.state.matrix, x + width, y + height);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
  }

  private rectElement(x: number, y: number, width: number, height: number, attributes: string): void {
    const box = this.axisAlignedRect(x, y, width, height);
    if (box) {
      this.body.push(`<rect x="${svgNumber(box.x)}" y="${svgNumber(box.y)}" width="${svgNumber(box.width)}" height="${svgNumber(box.height)}" ${attributes}/>`);
      this.stats.rects += 1;
      return;
    }
    const corners = [apply(this.state.matrix, x, y), apply(this.state.matrix, x + width, y), apply(this.state.matrix, x + width, y + height), apply(this.state.matrix, x, y + height)];
    this.body.push(`<path d="M${corners.map((corner) => `${svgNumber(corner[0])} ${svgNumber(corner[1])}`).join(' L')} Z" ${attributes}/>`);
    this.stats.paths += 1;
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    if (this.options.ignoreFullCanvasFill) {
      const box = this.axisAlignedRect(x, y, width, height);
      if (box && box.x <= 0 && box.y <= 0 && box.x + box.width >= this.options.width && box.y + box.height >= this.options.height) return;
    }
    const paint = this.paintAttributes('fill', this.state.fillStyle);
    if (!paint) return;
    this.rectElement(x, y, width, height, paint);
  }

  strokeRect(x: number, y: number, width: number, height: number): void {
    const attributes = this.strokeAttributes();
    if (!attributes) return;
    this.rectElement(x, y, width, height, attributes);
  }

  /** A canvas clears to transparent; on a drawing nothing has to be written for it. */
  clearRect(): void {
    // Intentionally empty: the drawing has no pixels to clear.
  }

  fillText(text: string, x: number, y: number): void {
    if (text === '') return;
    const paint = this.paintAttributes('fill', this.state.fillStyle);
    if (!paint) return;
    const font = parseFont(this.state.font);
    const [a, b, c, d, e, f] = this.state.matrix;
    const shift = BASELINE_SHIFT[this.state.textBaseline] ?? 0;
    const anchor = ANCHOR[this.state.textAlign] ?? 'start';
    const fontAttributes = `font-family="${escapeXml(font.family)}"${font.weight ? ` font-weight="${font.weight}"` : ''}${font.style ? ` font-style="${font.style}"` : ''}`;
    let element: string;
    if (Math.abs(b) < 1e-12 && Math.abs(c) < 1e-12 && a > 0 && Math.abs(a - d) < 1e-9 * a) {
      // Upright text at a uniform scale: written in page units.
      const [px, py] = apply(this.state.matrix, x, y);
      const size = font.size * a;
      element = `<text x="${svgNumber(px)}" y="${svgNumber(py + shift * size)}" font-size="${svgNumber(size)}" ${fontAttributes}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} ${paint}>${escapeXml(text)}</text>`;
    } else {
      element = `<text transform="matrix(${[a, b, c, d, e, f].map((value) => String(Math.round(value * 1e6) / 1e6)).join(' ')})" x="${svgNumber(x)}" y="${svgNumber(y + shift * font.size)}" font-size="${svgNumber(font.size)}" ${fontAttributes}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} ${paint}>${escapeXml(text)}</text>`;
    }
    this.body.push(element);
    this.stats.texts += 1;
  }

  /* --------------------------- structure ---------------------------- */

  /** Opens a group (a layer of the drawing); attributes are written as given (already escaped). */
  beginGroup(attributes: Record<string, string>): void {
    const written = Object.entries(attributes)
      .map(([name, value]) => `${name}="${escapeXml(value)}"`)
      .join(' ');
    this.body.push(`<g${written ? ` ${written}` : ''}>`);
    this.openGroups += 1;
  }

  endGroup(): void {
    if (this.openGroups === 0) return;
    this.body.push('</g>');
    this.openGroups -= 1;
  }

  /** Adds SVG markup made elsewhere (frame, title block); the caller is responsible for escaping. */
  raw(markup: string): void {
    this.body.push(markup);
  }

  /** The elements written so far, groups closed. */
  content(): string {
    return [...this.body, ...Array.from({ length: this.openGroups }, () => '</g>')].join('\n');
  }
}
