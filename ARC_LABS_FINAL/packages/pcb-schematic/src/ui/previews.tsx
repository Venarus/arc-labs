/** Small drawings: a symbol, a footprint, and the whole sheet with the part of it that is on screen. */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { FootprintDefinition, FootprintPad } from '../footprints/types';
import { fitView, type ViewTransform } from '../geometry/transform';
import { renderSheet } from '../schematic/render';
import { createSheet, indexSheet, sheetContentBounds } from '../schematic/model';
import type { Canvas2D, EdaTheme } from '../shared/theme';
import type { Id, Project } from '../shared/types';
import { unitBounds, type SymbolLibrary } from '../symbols/registry';

/** Runs a drawing function on a canvas in the size it is laid out with, and again when that changes. */
function useDrawing(draw: (ctx: CanvasRenderingContext2D, width: number, height: number, ratio: number) => void): React.RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef(draw);
  latest.current = draw;
  const paint = (): void => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width === 0 || height === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
    }
    latest.current(ctx, width, height, ratio);
  };
  useEffect(paint);
  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return canvas;
}

export function SymbolPreview(props: { library: SymbolLibrary; definitionId: string; theme: EdaTheme; className?: string; label: string }): ReactNode {
  const { library, definitionId, theme } = props;
  const canvas = useDrawing((ctx, width, height, ratio) => {
    const definition = library.symbolForDefinition(definitionId);
    const unit = definition?.units[0];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = theme.surface;
    ctx.fillRect(0, 0, width * ratio, height * ratio);
    if (!definition || !unit) return;
    // One symbol on a sheet of its own, drawn by the renderer of the editor.
    const sheet = createSheet('preview', 'preview');
    sheet.symbols.push({ id: 'symbol', componentId: 'part', symbolId: definition.id, unit: 0, x: 0, y: 0, rotation: 0, mirror: false });
    const project = {
      components: [{ id: 'part', definitionId, reference: `${definition.referencePrefix}1`, value: definition.defaultValue }],
      nets: [],
    } as unknown as Project;
    const bounds = unitBounds(unit).full;
    const view = fitView({ minX: bounds.minX - 5, minY: bounds.minY - 5, maxX: bounds.maxX + 5, maxY: bounds.maxY + 5 }, width, height, 4);
    view.scale = Math.min(view.scale, 7);
    view.offsetX = width / 2 - ((bounds.minX + bounds.maxX) / 2) * view.scale;
    view.offsetY = height / 2 - ((bounds.minY + bounds.maxY) / 2) * view.scale;
    renderSheet(ctx, project, { ...sheet, width: 0, height: 0 }, library, {
      view,
      width,
      height,
      pixelRatio: ratio,
      theme: { ...theme, background: theme.surface, sheetBorder: theme.surface },
      selection: new Set(),
      showGrid: false,
      gridSize: 0,
    });
  });
  return <canvas ref={canvas} className={props.className ?? 'nl-preview'} role="img" aria-label={props.label} />;
}

function drawPad(ctx: Canvas2D, pad: FootprintPad, copper: string, hole: string): void {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  if (pad.rotation) ctx.rotate((-pad.rotation * Math.PI) / 180);
  ctx.fillStyle = copper;
  if (pad.type !== 'npth') {
    if (pad.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, pad.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (pad.shape === 'oval') {
      const along = pad.width >= pad.height;
      const radius = Math.min(pad.width, pad.height) / 2;
      const reach = Math.max(pad.width, pad.height) / 2 - radius;
      ctx.lineCap = 'round';
      ctx.strokeStyle = copper;
      ctx.lineWidth = radius * 2;
      ctx.beginPath();
      ctx.moveTo(along ? -reach : 0, along ? 0 : -reach);
      ctx.lineTo(along ? reach : 0, along ? 0 : reach);
      ctx.stroke();
    } else {
      ctx.fillRect(-pad.width / 2, -pad.height / 2, pad.width, pad.height);
    }
  }
  if (pad.drill) {
    ctx.fillStyle = hole;
    ctx.beginPath();
    ctx.arc(0, 0, pad.drill.diameter / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Pads and silkscreen of a footprint, seen from above. */
export function FootprintPreview(props: { footprint: FootprintDefinition; theme: EdaTheme; className?: string; label: string }): ReactNode {
  const { footprint, theme } = props;
  const canvas = useDrawing((ctx, width, height, ratio) => {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = theme.boardFill;
    ctx.fillRect(0, 0, width, height);
    const box = footprint.courtyard;
    const view = fitView({ minX: box.minX - 0.5, minY: box.minY - 0.5, maxX: box.maxX + 0.5, maxY: box.maxY + 0.5 }, width, height, 6);
    ctx.setTransform(ratio * view.scale, 0, 0, ratio * view.scale, ratio * view.offsetX, ratio * view.offsetY);
    for (const graphic of footprint.graphics) {
      if (graphic.layer !== 'silk') continue;
      ctx.strokeStyle = '#e9e9e4';
      ctx.lineWidth = Math.max(graphic.width, 1 / view.scale);
      ctx.beginPath();
      if (graphic.type === 'line') {
        ctx.moveTo(graphic.x1, graphic.y1);
        ctx.lineTo(graphic.x2, graphic.y2);
      } else if (graphic.type === 'circle') {
        ctx.arc(graphic.cx, graphic.cy, graphic.r, 0, Math.PI * 2);
      } else if (graphic.type === 'arc') {
        ctx.arc(graphic.cx, graphic.cy, graphic.r, (graphic.startDeg * Math.PI) / 180, (graphic.endDeg * Math.PI) / 180);
      } else {
        for (let index = 0; index + 1 < graphic.points.length; index += 2) {
          const x = graphic.points[index] ?? 0;
          const y = graphic.points[index + 1] ?? 0;
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
      ctx.stroke();
    }
    for (const pad of footprint.pads) drawPad(ctx, pad, theme.padThroughHole, theme.drill);
  });
  return <canvas ref={canvas} className={props.className ?? 'nl-preview'} role="img" aria-label={props.label} />;
}

/** The whole drawing in small, with a frame around what the editor shows. A click or a drag brings a place into view. */
export function SheetOverview(props: {
  project: Project;
  sheetId: Id;
  library: SymbolLibrary;
  theme: EdaTheme;
  view: ViewTransform | null;
  viewport: { width: number; height: number };
  label: string;
  onFocus(point: { x: number; y: number }): void;
}): ReactNode {
  const { project, library, theme, view, viewport } = props;
  const sheet = project.schematic.sheets.find((entry) => entry.id === props.sheetId) ?? project.schematic.sheets[0];
  const shown = useRef<ViewTransform | null>(null);
  const canvas = useDrawing((ctx, width, height, ratio) => {
    if (!sheet) return;
    const content = sheetContentBounds(indexSheet(sheet, library));
    const bounds = {
      minX: Math.min(0, content?.minX ?? 0),
      minY: Math.min(0, content?.minY ?? 0),
      maxX: Math.max(sheet.width, content?.maxX ?? 0),
      maxY: Math.max(sheet.height, content?.maxY ?? 0),
    };
    const small = fitView(bounds, width, height, 4);
    shown.current = small;
    renderSheet(ctx, project, sheet, library, { view: small, width, height, pixelRatio: ratio, theme, selection: new Set(), showGrid: false, gridSize: 0 });
    if (view && viewport.width > 0) {
      const left = -view.offsetX / view.scale;
      const top = -view.offsetY / view.scale;
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.5 / small.scale;
      ctx.strokeRect(left, top, viewport.width / view.scale, viewport.height / view.scale);
    }
  });
  const follow = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const small = shown.current;
    if (!small || event.buttons !== 1) return;
    const box = event.currentTarget.getBoundingClientRect();
    props.onFocus({ x: (event.clientX - box.left - small.offsetX) / small.scale, y: (event.clientY - box.top - small.offsetY) / small.scale });
  };
  return (
    <canvas
      ref={canvas}
      className="nl-overview"
      role="img"
      aria-label={props.label}
      data-testid="sheet-overview"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        follow(event);
      }}
      onPointerMove={follow}
    />
  );
}
