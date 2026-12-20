/**
 * Bağımlılıksız SVG çizimleri: çizgi grafiği (doğrusal / logaritmik x ekseni)
 * ve sayısal zamanlama diyagramı. Çizilen tüm veriler simülasyon sonucundan gelir.
 */

import type { ReactElement } from 'react';
import { formatEngineering } from '../index.ts';
import type { DigitalTrace } from '../index.ts';

export interface Series {
  id: string;
  label: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
}

export const SERIES_COLORS = ['#e8b339', '#4fb3d9', '#7bd88f', '#e06c75', '#c792ea', '#f78c6c', '#89ddff', '#d4d4d4'];

const WIDTH = 860;
const MARGIN = { left: 64, right: 16, top: 14, bottom: 34 };

/** Okunaklı eksen adımları (1, 2, 5 × 10ⁿ). */
function niceTicks(low: number, high: number, count: number): number[] {
  if (!(high > low)) return [low];
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const step = (fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10) * power;
  const ticks: number[] = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step * 1e-9; value += step) ticks.push(Math.abs(value) < step * 1e-9 ? 0 : value);
  return ticks;
}

function extent(series: Series[], pick: 'x' | 'y', positiveOnly: boolean): [number, number] {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const entry of series) {
    const values = entry[pick];
    for (let i = 0; i < values.length; i++) {
      const value = values[i] as number;
      if (!Number.isFinite(value) || (positiveOnly && value <= 0)) continue;
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  if (low > high) return [0, 1];
  if (low === high) {
    const pad = Math.abs(low) > 0 ? Math.abs(low) * 0.1 : 1;
    return [low - pad, high + pad];
  }
  return [low, high];
}

/** Piksel sütunu başına en küçük/en büyük değeri koruyarak yol üretir (büyük veri için). */
function pathOf(entry: Series, mapX: (value: number) => number, mapY: (value: number) => number, plotWidth: number): string {
  const count = Math.min(entry.x.length, entry.y.length);
  const parts: string[] = [];
  if (count <= plotWidth * 2) {
    for (let i = 0; i < count; i++) {
      const x = entry.x[i] as number;
      const y = entry.y[i] as number;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      parts.push(`${parts.length === 0 ? 'M' : 'L'}${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`);
    }
    return parts.join('');
  }
  let column = Number.NaN;
  let low = 0;
  let high = 0;
  const flush = (): void => {
    if (Number.isNaN(column)) return;
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${column.toFixed(1)},${mapY(low).toFixed(1)}L${column.toFixed(1)},${mapY(high).toFixed(1)}`);
  };
  for (let i = 0; i < count; i++) {
    const x = entry.x[i] as number;
    const y = entry.y[i] as number;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const pixel = Math.round(mapX(x));
    if (pixel !== column) {
      flush();
      column = pixel;
      low = y;
      high = y;
    } else {
      if (y < low) low = y;
      if (y > high) high = y;
    }
  }
  flush();
  return parts.join('');
}

export interface LinePlotProps {
  series: Series[];
  xUnit: string;
  yUnit: string;
  logX?: boolean;
  height?: number;
  title?: string;
  /** Osiloskop ızgarası: sabit bölme sayısı. */
  divisions?: { x: number; y: number };
}

export function LinePlot({ series, xUnit, yUnit, logX = false, height = 250, title, divisions }: LinePlotProps): ReactElement {
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const [xLow, xHigh] = extent(series, 'x', logX);
  let [yLow, yHigh] = extent(series, 'y', false);
  const pad = (yHigh - yLow) * 0.06;
  yLow -= pad;
  yHigh += pad;
  const tx = (value: number): number => (logX ? Math.log10(value) : value);
  const mapX = (value: number): number => MARGIN.left + ((tx(value) - tx(xLow)) / (tx(xHigh) - tx(xLow) || 1)) * plotWidth;
  const mapY = (value: number): number => MARGIN.top + (1 - (value - yLow) / (yHigh - yLow || 1)) * plotHeight;
  let xTicks: number[];
  if (divisions !== undefined) {
    xTicks = Array.from({ length: divisions.x + 1 }, (_, i) => xLow + ((xHigh - xLow) * i) / divisions.x);
  } else if (logX) {
    xTicks = [];
    for (let decade = Math.ceil(Math.log10(xLow) - 1e-9); decade <= Math.log10(xHigh) + 1e-9; decade++) xTicks.push(10 ** decade);
  } else {
    xTicks = niceTicks(xLow, xHigh, 8);
  }
  const yTicks = divisions !== undefined ? Array.from({ length: divisions.y + 1 }, (_, i) => yLow + ((yHigh - yLow) * i) / divisions.y) : niceTicks(yLow, yHigh, 6);
  return (
    <figure className="plot">
      {title !== undefined && <figcaption>{title}</figcaption>}
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={title ?? 'grafik'}>
        <rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} className="plot-area" />
        {xTicks.map((tick) => (
          <g key={`x${tick}`}>
            <line x1={mapX(tick)} x2={mapX(tick)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} className="grid" />
            <text x={mapX(tick)} y={height - 14} textAnchor="middle" className="tick">
              {formatEngineering(tick, xUnit, { digits: 3 })}
            </text>
          </g>
        ))}
        {yTicks.map((tick) => (
          <g key={`y${tick}`}>
            <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={mapY(tick)} y2={mapY(tick)} className="grid" />
            <text x={MARGIN.left - 6} y={mapY(tick) + 4} textAnchor="end" className="tick">
              {formatEngineering(tick, yUnit, { digits: 3 })}
            </text>
          </g>
        ))}
        {series.map((entry, index) => (
          <path key={entry.id} d={pathOf(entry, mapX, mapY, plotWidth)} fill="none" stroke={SERIES_COLORS[index % SERIES_COLORS.length]} strokeWidth={1.6} />
        ))}
      </svg>
      <div className="legend">
        {series.map((entry, index) => (
          <span key={entry.id}>
            <i style={{ background: SERIES_COLORS[index % SERIES_COLORS.length] }} />
            {entry.label}
          </span>
        ))}
      </div>
    </figure>
  );
}

const LEVEL_NAMES = ['L', 'H', 'X', 'Z'] as const;

/** Sayısal zamanlama diyagramı: L/H çizgi, X taralı kırmızı, Z orta kesikli çizgi. */
export function DigitalPlot({ traces, stopTime }: { traces: DigitalTrace[]; stopTime: number }): ReactElement {
  const rowHeight = 34;
  const labelWidth = 150;
  const plotWidth = WIDTH - labelWidth - 16;
  const height = traces.length * rowHeight + 30;
  const mapX = (time: number): number => labelWidth + (Math.min(time, stopTime) / (stopTime || 1)) * plotWidth;
  const ticks = niceTicks(0, stopTime, 8);
  return (
    <figure className="plot">
      <figcaption>Sayısal zamanlama diyagramı</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label="sayısal zamanlama diyagramı">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={mapX(tick)} x2={mapX(tick)} y1={4} y2={height - 24} className="grid" />
            <text x={mapX(tick)} y={height - 8} textAnchor="middle" className="tick">
              {formatEngineering(tick, 's', { digits: 3 })}
            </text>
          </g>
        ))}
        {traces.map((trace, row) => {
          const top = row * rowHeight + 8;
          const highY = top + 3;
          const lowY = top + rowHeight - 12;
          const middle = (highY + lowY) / 2;
          const segments: ReactElement[] = [];
          let path = '';
          let penUp = true;
          for (let i = 0; i < trace.times.length; i++) {
            const start = mapX(trace.times[i] as number);
            const end = mapX(i + 1 < trace.times.length ? (trace.times[i + 1] as number) : stopTime);
            const state = trace.states[i] as number;
            if (state === 2) {
              segments.push(<rect key={`x${i}`} x={start} y={highY} width={Math.max(0.5, end - start)} height={lowY - highY} className="logic-x" />);
              penUp = true;
              continue;
            }
            if (state === 3) {
              segments.push(<line key={`z${i}`} x1={start} x2={end} y1={middle} y2={middle} className="logic-z" />);
              penUp = true;
              continue;
            }
            const y = state === 1 ? highY : lowY;
            path += `${penUp ? 'M' : 'L'}${start.toFixed(1)},${y.toFixed(1)}L${end.toFixed(1)},${y.toFixed(1)}`;
            penUp = false;
          }
          const last = trace.states.length > 0 ? (LEVEL_NAMES[trace.states[trace.states.length - 1] as number] ?? '?') : '?';
          return (
            <g key={trace.id}>
              <text x={8} y={middle + 4} className="trace-label">
                {trace.label} = {last}
              </text>
              {segments}
              <path d={path} fill="none" stroke={SERIES_COLORS[row % SERIES_COLORS.length]} strokeWidth={1.6} />
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
