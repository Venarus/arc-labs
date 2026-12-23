/**
 * Draws the content of a component's screen on a canvas (see displays.ts for the content).
 *
 * The functions draw with the 2D canvas API only and keep no state: the same content always
 * gives the same picture. Sizes are fractions of the canvas, so the picture fits any resolution.
 */
import { traceHeight } from './displays';
import type { CharacterLcdContent, DisplayContent, GeneratorContent, MultimeterContent, OscilloscopeContent, SupplyContent } from './displays';
import { paintPixels } from './screens/pixels';

/** The part of the 2D canvas API the painters use (a real context, or a recorder in tests). */
export type Painter = Pick<
  CanvasRenderingContext2D,
  | 'fillRect'
  | 'strokeRect'
  | 'fillText'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'stroke'
  | 'fill'
  | 'arc'
  | 'closePath'
  | 'setLineDash'
  | 'save'
  | 'restore'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'globalAlpha'
  | 'lineJoin'
>;

const MONO = '"Cascadia Mono", Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
const SANS = '"Segoe UI", "Noto Sans", Arial, sans-serif';

const font = (px: number, family = MONO, weight = 600): string => `${weight} ${Math.max(6, Math.round(px))}px ${family}`;

/* ------------------------------------------------------------------ multimeter */

const LCD_PAPER = '#b9c4ae';
const LCD_INK = '#161c14';
const LCD_FAINT = 'rgba(22, 28, 20, 0.55)';

function paintMultimeter(ctx: Painter, width: number, height: number, content: MultimeterContent): void {
  ctx.fillStyle = LCD_PAPER;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = LCD_INK;
  ctx.textBaseline = 'alphabetic';

  // Mode at the top left, beeper at the top right.
  ctx.textAlign = 'left';
  ctx.font = font(height * 0.17, SANS, 700);
  ctx.fillText(content.mode, width * 0.05, height * 0.2);
  if (content.beep) {
    ctx.textAlign = 'right';
    ctx.fillText('•)))', width * 0.95, height * 0.2);
  }

  // Digits and unit share the line: the unit is narrower and sits at the right edge.
  ctx.textAlign = 'right';
  ctx.font = font(height * 0.2, SANS, 700);
  ctx.fillText(content.unit, width * 0.96, height * 0.7);
  ctx.font = font(height * 0.5, MONO, 700);
  ctx.fillText(content.digits, width * 0.74, height * 0.7);

  if (content.note) {
    ctx.textAlign = 'center';
    ctx.font = font(height * 0.115, SANS, 700);
    ctx.fillStyle = LCD_FAINT;
    ctx.fillRect(width * 0.03, height * 0.79, width * 0.94, height * 0.17);
    ctx.fillStyle = LCD_PAPER;
    ctx.fillText(content.note, width * 0.5, height * 0.915);
  }
}

/* ------------------------------------------------------------------ oscilloscope */

const SCOPE_BACK = '#05100c';
const SCOPE_GRID = 'rgba(120, 190, 150, 0.32)';
const SCOPE_AXIS = 'rgba(150, 215, 175, 0.6)';
const SCOPE_TEXT = '#cfe9d8';
const TRACE_COLOURS: readonly [string, string] = ['#ffd84a', '#4fd6ff'];
/** Points of a full sweep (see SCOPE_POINTS of the simulation engine). */
const SWEEP_POINTS = 120;

function paintOscilloscope(ctx: Painter, width: number, height: number, content: OscilloscopeContent): void {
  ctx.fillStyle = SCOPE_BACK;
  ctx.fillRect(0, 0, width, height);

  // The graticule takes the screen except for a text line above and two below.
  const left = width * 0.02;
  const right = width * 0.98;
  const top = height * 0.085;
  const bottom = height * 0.83;
  const plotWidth = right - left;
  const plotHeight = bottom - top;
  const [columns, rows] = content.divisions;

  ctx.lineWidth = Math.max(1, width / 512);
  ctx.strokeStyle = SCOPE_GRID;
  ctx.beginPath();
  for (let column = 0; column <= columns; column += 1) {
    const x = left + (plotWidth * column) / columns;
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let row = 0; row <= rows; row += 1) {
    const y = top + (plotHeight * row) / rows;
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();
  ctx.strokeStyle = SCOPE_AXIS;
  ctx.beginPath();
  ctx.moveTo(left, top + plotHeight / 2);
  ctx.lineTo(right, top + plotHeight / 2);
  ctx.moveTo(left + plotWidth / 2, top);
  ctx.lineTo(left + plotWidth / 2, bottom);
  ctx.stroke();

  if (content.trigger !== null) {
    const y = bottom - plotHeight * content.trigger;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 150, 60, 0.75)';
    ctx.setLineDash([width / 90, width / 90]);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.restore();
  }

  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, width / 300);
  content.traces.forEach((trace, channel) => {
    if (!trace || trace.length === 0) return;
    ctx.strokeStyle = TRACE_COLOURS[channel as 0 | 1];
    ctx.beginPath();
    trace.forEach((count, index) => {
      const x = left + (plotWidth * index) / (SWEEP_POINTS - 1);
      const y = bottom - plotHeight * Math.min(1, Math.max(0, traceHeight(count, rows)));
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });

  ctx.textBaseline = 'alphabetic';
  ctx.font = font(height * 0.052, SANS, 600);
  ctx.textAlign = 'left';
  ctx.fillStyle = TRACE_COLOURS[0];
  ctx.fillText(content.scales[0], left, height * 0.062);
  ctx.fillStyle = TRACE_COLOURS[1];
  ctx.fillText(content.scales[1], left + plotWidth * 0.33, height * 0.062);
  ctx.fillStyle = SCOPE_TEXT;
  ctx.fillText(content.timeBase, left + plotWidth * 0.66, height * 0.062);
  ctx.textAlign = 'right';
  ctx.fillText(content.status, right, height * 0.062);

  ctx.textAlign = 'left';
  ctx.fillStyle = TRACE_COLOURS[0];
  ctx.fillText(content.readouts[0], left, height * 0.905);
  ctx.fillStyle = TRACE_COLOURS[1];
  ctx.fillText(content.readouts[1], left, height * 0.975);

  if (content.note) {
    ctx.textAlign = 'center';
    ctx.font = font(height * 0.07, SANS, 700);
    ctx.fillStyle = 'rgba(5, 16, 12, 0.85)';
    ctx.fillRect(left + plotWidth * 0.2, top + plotHeight * 0.4, plotWidth * 0.6, plotHeight * 0.2);
    ctx.fillStyle = SCOPE_TEXT;
    ctx.fillText(content.note, left + plotWidth / 2, top + plotHeight * 0.53);
  }
}

/* ------------------------------------------------------------------ function generator */

function paintGenerator(ctx: Painter, width: number, height: number, content: GeneratorContent): void {
  ctx.fillStyle = '#06140f';
  ctx.fillRect(0, 0, width, height);
  const ink = content.output ? '#7dffb0' : '#4f8f6c';
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.textBaseline = 'alphabetic';

  ctx.textAlign = 'left';
  ctx.font = font(height * 0.3, MONO, 700);
  ctx.fillText(content.frequency, width * 0.05, height * 0.42);
  ctx.font = font(height * 0.14, SANS, 600);
  ctx.fillText(content.amplitude, width * 0.05, height * 0.68);
  ctx.fillText(content.offset, width * 0.05, height * 0.9);

  // One and a half periods of the selected waveform, as a pictogram.
  const x0 = width * 0.62;
  const x1 = width * 0.95;
  const mid = height * 0.36;
  const swing = height * 0.2;
  const steps = 36;
  ctx.lineWidth = Math.max(1.5, width / 180);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let step = 0; step <= steps; step += 1) {
    const phase = (step / steps) * 1.5;
    const cycle = phase - Math.floor(phase);
    const level =
      content.waveform === 'square' ? (cycle < 0.5 ? 1 : -1) : content.waveform === 'triangle' ? (cycle < 0.25 ? cycle * 4 : cycle < 0.75 ? 2 - cycle * 4 : cycle * 4 - 4) : Math.sin(cycle * 2 * Math.PI);
    const x = x0 + ((x1 - x0) * step) / steps;
    const y = mid - swing * level;
    if (step === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.font = font(height * 0.13, SANS, 700);
  ctx.fillStyle = content.output ? '#7dffb0' : '#ff8a5c';
  ctx.fillText(content.outputLabel, width * 0.95, height * 0.9);
}

/* ------------------------------------------------------------------ power supply */

function paintSupply(ctx: Painter, width: number, height: number, content: SupplyContent): void {
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  ctx.font = font(height * 0.36, MONO, 700);
  ctx.fillStyle = '#ff5a4a';
  ctx.fillText(content.voltage, width * 0.7, height * 0.42);
  ctx.fillStyle = '#ffc247';
  ctx.fillText(content.current, width * 0.7, height * 0.88);
  ctx.font = font(height * 0.2, SANS, 700);
  ctx.fillStyle = content.limiting ? '#ff5a4a' : content.mode === 'KAPALI' ? '#8a939c' : '#6fe39a';
  ctx.fillText(content.mode, width * 0.96, height * 0.42);
}

/* ------------------------------------------------------------------ character LCD */

/** The printable characters of the HD44780 (ROM A00) that differ from ASCII. */
const LCD_SPECIAL: Readonly<Record<number, string>> = { 0x5c: '¥', 0x7e: '→', 0x7f: '←' };

function paintCharacterLcd(ctx: Painter, width: number, height: number, content: CharacterLcdContent): void {
  // The backlight decides the colour of the glass, the contrast how dark the dots are.
  const lit = content.backlight;
  const mix = (dark: number, bright: number): number => Math.round(dark + (bright - dark) * lit);
  ctx.fillStyle = `rgb(${mix(38, 126)}, ${mix(52, 204)}, ${mix(30, 40)})`;
  ctx.fillRect(0, 0, width, height);

  const { columns, rows } = content;
  const cellWidth = (width * 0.94) / columns;
  const cellHeight = (height * 0.8) / rows;
  const originX = width * 0.03;
  const originY = height * 0.1;
  const ink = `rgba(14, 26, 12, ${(0.08 + 0.87 * content.contrast).toFixed(3)})`;
  const cellBack = `rgba(20, 40, 16, ${(0.05 + 0.06 * content.contrast).toFixed(3)})`;
  const dotWidth = (cellWidth * 0.8) / 5;
  const dotHeight = (cellHeight * 0.88) / 8;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(cellHeight * 0.86, MONO, 700);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      const code = content.codes[index] ?? 0x20;
      const x = originX + column * cellWidth;
      const y = originY + row * cellHeight;
      ctx.fillStyle = cellBack;
      ctx.fillRect(x + cellWidth * 0.1, y + cellHeight * 0.06, cellWidth * 0.8, cellHeight * 0.88);
      ctx.fillStyle = ink;
      if (code < 0x10) {
        // A character the program defined: its eight rows of five dots come from the simulated controller.
        const glyph = (code & 7) * 8;
        for (let line = 0; line < 8; line += 1) {
          const bits = content.cgram[glyph + line] ?? 0;
          for (let bit = 0; bit < 5; bit += 1) {
            if (bits & (0x10 >> bit)) {
              ctx.fillRect(x + cellWidth * 0.1 + bit * dotWidth, y + cellHeight * 0.06 + line * dotHeight, dotWidth * 0.9, dotHeight * 0.9);
            }
          }
        }
      } else if (code !== 0x20) {
        const character = LCD_SPECIAL[code] ?? (code < 0x7e ? String.fromCharCode(code) : code === 0xff ? '█' : '▒');
        ctx.fillText(character, x + cellWidth / 2, y + cellHeight * 0.52);
      }
      if (index === content.cursor) {
        ctx.fillRect(x + cellWidth * 0.1, y + cellHeight * 0.86, cellWidth * 0.8, cellHeight * 0.08);
      }
    }
  }
}

/** Draws the content of a screen over the whole canvas. */
export function paintDisplay(ctx: Painter, width: number, height: number, content: DisplayContent): void {
  ctx.save();
  ctx.globalAlpha = 1;
  switch (content.kind) {
    case 'multimeter':
      paintMultimeter(ctx, width, height, content);
      break;
    case 'oscilloscope':
      paintOscilloscope(ctx, width, height, content);
      break;
    case 'function-generator':
      paintGenerator(ctx, width, height, content);
      break;
    case 'power-supply':
      paintSupply(ctx, width, height, content);
      break;
    case 'character-lcd':
      paintCharacterLcd(ctx, width, height, content);
      break;
    case 'graphic':
      paintPixels(ctx, width, height, content.image);
      break;
  }
  ctx.restore();
}
