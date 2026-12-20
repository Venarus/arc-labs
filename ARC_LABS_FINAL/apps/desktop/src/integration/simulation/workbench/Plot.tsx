import { useEffect, useRef, useState } from 'react';

export interface PlotSeries {
  id: string;
  label: string;
  color: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
}

export interface PlotProps {
  series: readonly PlotSeries[];
  xScale?: 'linear' | 'log';
  xRange?: readonly [number, number];
  yRange?: readonly [number, number];
  /** A fixed grid of equal divisions (oscilloscope screen) instead of round tick values. */
  divisions?: { x: number; y: number };
  formatX(value: number): string;
  formatY(value: number): string;
  /** Hide the vertical scale (each trace of an oscilloscope has its own). */
  hideYLabels?: boolean;
  testId?: string;
}

export const SERIES_COLORS = ['#e3b755', '#5fb6dc', '#dc7aa9', '#6fcf8e', '#c79a6b', '#9c8ff2', '#e2805f', '#8fd0c8'] as const;
export const seriesColor = (index: number): string => SERIES_COLORS[index % SERIES_COLORS.length] as string;

const MARGIN = { left: 62, right: 14, top: 10, bottom: 24 };

function niceStep(span: number, target: number): number {
  const raw = span / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function extent(series: readonly PlotSeries[], pick: (entry: PlotSeries) => ArrayLike<number>, positiveOnly: boolean): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const entry of series) {
    const values = pick(entry);
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index] as number;
      if (!Number.isFinite(value) || (positiveOnly && !(value > 0))) continue;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  return min <= max ? [min, max] : null;
}

function padded(range: [number, number]): [number, number] {
  const [min, max] = range;
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    return [min - pad, max + pad];
  }
  const pad = (max - min) * 0.06;
  return [min - pad, max + pad];
}

interface Hover {
  x: number;
  left: number;
  values: { label: string; color: string; value: number }[];
}

/** A line chart on a canvas: the series of a simulation over time, frequency or a swept value. */
export function Plot({ series, xScale = 'linear', xRange, yRange, divisions, formatX, formatY, hideYLabels, testId }: PlotProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<Hover | null>(null);
  const geometry = useRef<{ toValueX(pixel: number): number; x0: number; x1: number } | null>(null);

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || size.width < 40 || size.height < 40) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(size.width * ratio);
    element.height = Math.round(size.height * ratio);
    const context = element.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);

    const style = getComputedStyle(element);
    const lineColor = style.getPropertyValue('--nl-line-2').trim() || '#2a2a2f';
    const majorColor = style.getPropertyValue('--nl-line-3').trim() || '#3b3b42';
    const textColor = style.getPropertyValue('--nl-fg-2').trim() || '#8c8e95';
    const font = `10.5px ${style.getPropertyValue('--nl-font-mono').trim() || 'monospace'}`;

    const log = xScale === 'log';
    const xExtent = xRange ? ([...xRange] as [number, number]) : extent(series, (entry) => entry.x, log);
    const yExtent = yRange ? ([...yRange] as [number, number]) : extent(series, (entry) => entry.y, false);
    const plot = { left: hideYLabels ? 10 : MARGIN.left, right: size.width - MARGIN.right, top: MARGIN.top, bottom: size.height - MARGIN.bottom };
    const width = plot.right - plot.left;
    const height = plot.bottom - plot.top;
    geometry.current = null;
    if (!xExtent || !yExtent || width < 20 || height < 20) return;

    const [xMin, xMax] = xRange ? xExtent : xExtent[0] === xExtent[1] ? padded(xExtent) : xExtent;
    const [yMin, yMax] = yRange ? yExtent : padded(yExtent);
    const forwardX = (value: number): number => (log ? Math.log10(value) : value);
    const fx0 = forwardX(xMin);
    const fx1 = forwardX(xMax);
    const toPixelX = (value: number): number => plot.left + ((forwardX(value) - fx0) / (fx1 - fx0 || 1)) * width;
    const toPixelY = (value: number): number => plot.bottom - ((value - yMin) / (yMax - yMin || 1)) * height;
    geometry.current = {
      x0: plot.left,
      x1: plot.right,
      toValueX: (pixel) => {
        const position = fx0 + ((pixel - plot.left) / width) * (fx1 - fx0);
        return log ? 10 ** position : position;
      },
    };

    // Grid and scales ---------------------------------------------------------------------
    context.font = font;
    context.lineWidth = 1;
    context.textBaseline = 'middle';
    const xTicks: number[] = [];
    const yTicks: number[] = [];
    if (divisions) {
      for (let index = 0; index <= divisions.x; index += 1) xTicks.push(xMin + ((xMax - xMin) * index) / divisions.x);
      for (let index = 0; index <= divisions.y; index += 1) yTicks.push(yMin + ((yMax - yMin) * index) / divisions.y);
    } else {
      if (log) {
        for (let decade = Math.ceil(fx0 - 1e-9); decade <= Math.floor(fx1 + 1e-9); decade += 1) xTicks.push(10 ** decade);
      } else {
        const step = niceStep(xMax - xMin, Math.max(2, Math.floor(width / 90)));
        for (let tick = Math.ceil(xMin / step) * step; tick <= xMax + step * 1e-6; tick += step) xTicks.push(Math.abs(tick) < step * 1e-9 ? 0 : tick);
      }
      const step = niceStep(yMax - yMin, Math.max(2, Math.floor(height / 34)));
      for (let tick = Math.ceil(yMin / step) * step; tick <= yMax + step * 1e-6; tick += step) yTicks.push(Math.abs(tick) < step * 1e-9 ? 0 : tick);
    }
    context.strokeStyle = lineColor;
    context.fillStyle = textColor;
    context.beginPath();
    for (const tick of xTicks) {
      const x = Math.round(toPixelX(tick)) + 0.5;
      context.moveTo(x, plot.top);
      context.lineTo(x, plot.bottom);
    }
    for (const tick of yTicks) {
      const y = Math.round(toPixelY(tick)) + 0.5;
      context.moveTo(plot.left, y);
      context.lineTo(plot.right, y);
    }
    context.stroke();
    if (log && !divisions) {
      // Minor lines 2..9 of every decade.
      context.globalAlpha = 0.45;
      context.beginPath();
      for (let decade = Math.floor(fx0); decade <= Math.floor(fx1); decade += 1) {
        for (let factor = 2; factor <= 9; factor += 1) {
          const value = factor * 10 ** decade;
          if (value <= xMin || value >= xMax) continue;
          const x = Math.round(toPixelX(value)) + 0.5;
          context.moveTo(x, plot.top);
          context.lineTo(x, plot.bottom);
        }
      }
      context.stroke();
      context.globalAlpha = 1;
    }
    context.strokeStyle = majorColor;
    context.strokeRect(plot.left + 0.5, plot.top + 0.5, width - 1, height - 1);
    if (divisions) {
      // Centre cross of an oscilloscope screen.
      context.beginPath();
      const centreX = Math.round(plot.left + width / 2) + 0.5;
      const centreY = Math.round(plot.top + height / 2) + 0.5;
      context.moveTo(centreX, plot.top);
      context.lineTo(centreX, plot.bottom);
      context.moveTo(plot.left, centreY);
      context.lineTo(plot.right, centreY);
      context.stroke();
    }
    context.textAlign = 'center';
    // Labels never run into each other: on a narrow plot only every n-th line is labelled.
    const labelEvery = Math.max(divisions ? 2 : 1, Math.ceil((xTicks.length * 64) / Math.max(1, width)));
    xTicks.forEach((tick, index) => {
      if (index % labelEvery === 0) context.fillText(formatX(tick), Math.min(plot.right - 18, Math.max(plot.left + 18, toPixelX(tick))), plot.bottom + 12);
    });
    if (!hideYLabels) {
      context.textAlign = 'right';
      for (const tick of yTicks) context.fillText(formatY(tick), plot.left - 6, toPixelY(tick));
    }

    // Traces -------------------------------------------------------------------------------
    context.save();
    context.beginPath();
    context.rect(plot.left, plot.top, width, height);
    context.clip();
    context.lineWidth = 1.4;
    context.lineJoin = 'round';
    for (const entry of series) {
      const count = Math.min(entry.x.length, entry.y.length);
      if (count === 0) continue;
      context.strokeStyle = entry.color;
      context.beginPath();
      let started = false;
      // More samples than pixels: draw the envelope of every pixel column.
      const columns = count > width * 3;
      let column = Number.NaN;
      let low = 0;
      let high = 0;
      let last = 0;
      const flush = (): void => {
        if (Number.isNaN(column)) return;
        if (!started) {
          context.moveTo(column, toPixelY(low));
          started = true;
        } else {
          context.lineTo(column, toPixelY(low));
        }
        context.lineTo(column, toPixelY(high));
        context.lineTo(column, toPixelY(last));
      };
      for (let index = 0; index < count; index += 1) {
        const xValue = entry.x[index] as number;
        const yValue = entry.y[index] as number;
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue) || (log && !(xValue > 0))) continue;
        const px = toPixelX(xValue);
        if (columns) {
          const rounded = Math.round(px);
          if (rounded !== column) {
            flush();
            column = rounded;
            low = yValue;
            high = yValue;
          } else {
            if (yValue < low) low = yValue;
            if (yValue > high) high = yValue;
          }
          last = yValue;
        } else if (!started) {
          context.moveTo(px, toPixelY(yValue));
          started = true;
        } else {
          context.lineTo(px, toPixelY(yValue));
        }
      }
      if (columns) flush();
      // A single value has no line: mark it.
      if (count === 1 && started) context.arc(toPixelX(entry.x[0] as number), toPixelY(entry.y[0] as number), 2.5, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }, [series, size, xScale, xRange, yRange, divisions, formatX, formatY, hideYLabels]);

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const state = geometry.current;
    const element = wrapper.current;
    if (!state || !element) return;
    const left = event.clientX - element.getBoundingClientRect().left;
    if (left < state.x0 || left > state.x1) {
      setHover(null);
      return;
    }
    const xValue = state.toValueX(left);
    const values: Hover['values'] = [];
    for (const entry of series) {
      const count = Math.min(entry.x.length, entry.y.length);
      if (count === 0) continue;
      // Nearest sample (the x values of a series are ascending).
      let low = 0;
      let high = count - 1;
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if ((entry.x[middle] as number) <= xValue) low = middle;
        else high = middle;
      }
      const nearest = Math.abs((entry.x[low] as number) - xValue) <= Math.abs((entry.x[high] as number) - xValue) ? low : high;
      const value = entry.y[nearest] as number;
      if (Number.isFinite(value)) values.push({ label: entry.label, color: entry.color, value });
    }
    setHover(values.length > 0 ? { x: xValue, left, values } : null);
  };

  return (
    <div className="nl-sim-plot" ref={wrapper} data-testid={testId} data-series={series.length} onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)}>
      <canvas ref={canvas} style={{ width: size.width, height: size.height }} />
      {hover && (
        <>
          <div className="nl-sim-plot__cursor" style={{ left: hover.left }} />
          <div className={`nl-sim-plot__readout${hover.left > size.width / 2 ? ' is-left' : ''}`} style={hover.left > size.width / 2 ? { right: size.width - hover.left + 8 } : { left: hover.left + 8 }}>
            <strong>{formatX(hover.x)}</strong>
            {hover.values.slice(0, 8).map((entry) => (
              <span key={entry.label}>
                <i style={{ background: entry.color }} />
                {entry.label}: {divisions && hideYLabels ? '' : formatY(entry.value)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export interface LogicLane {
  id: string;
  label: string;
  color: string;
  /** State before the first event of the window: 'L', 'H', 'X' or 'Z'. */
  initial: string;
  times: ArrayLike<number>;
  states: readonly string[];
}

/** Timing diagram of digital channels: one lane per channel, high and low as two levels, unknown and high-impedance as a mid line. */
export function LogicPlot({ lanes, start, end, formatX, testId }: { lanes: readonly LogicLane[]; start: number; end: number; formatX(value: number): string; testId?: string }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const laneHeight = 30;
  const height = lanes.length * laneHeight + 26;

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || width < 80) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    const context = element.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const style = getComputedStyle(element);
    const lineColor = style.getPropertyValue('--nl-line-2').trim() || '#2a2a2f';
    const textColor = style.getPropertyValue('--nl-fg-2').trim() || '#8c8e95';
    context.font = `10.5px ${style.getPropertyValue('--nl-font-mono').trim() || 'monospace'}`;
    const left = 86;
    const right = width - 10;
    const span = end - start || 1;
    const toX = (time: number): number => left + ((Math.min(end, Math.max(start, time)) - start) / span) * (right - left);
    const levelOf = (state: string, top: number): number => (state === 'H' ? top + 6 : state === 'L' ? top + laneHeight - 6 : top + laneHeight / 2);

    lanes.forEach((lane, index) => {
      const top = index * laneHeight;
      context.strokeStyle = lineColor;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(0, top + laneHeight + 0.5);
      context.lineTo(width, top + laneHeight + 0.5);
      context.stroke();
      context.fillStyle = textColor;
      context.textBaseline = 'middle';
      context.textAlign = 'left';
      context.fillText(lane.label.slice(0, 12), 6, top + laneHeight / 2);

      context.strokeStyle = lane.color;
      context.lineWidth = 1.4;
      context.beginPath();
      let state = lane.initial;
      let y = levelOf(state, top);
      context.moveTo(left, y);
      for (let event = 0; event < lane.times.length; event += 1) {
        const x = toX(lane.times[event] as number);
        context.lineTo(x, y);
        state = lane.states[event] ?? state;
        y = levelOf(state, top);
        context.lineTo(x, y);
      }
      context.lineTo(right, y);
      context.stroke();
    });

    context.fillStyle = textColor;
    context.textAlign = 'center';
    const ticks = Math.max(1, Math.floor((right - left) / 110));
    for (let index = 0; index <= ticks; index += 1) {
      const time = start + (span * index) / ticks;
      context.fillText(formatX(time), Math.min(right - 20, Math.max(left + 20, toX(time))), height - 10);
    }
  }, [lanes, start, end, width, height, formatX]);

  return (
    <div className="nl-sim-logic" ref={wrapper} data-testid={testId} data-lanes={lanes.length}>
      <canvas ref={canvas} style={{ width, height }} />
    </div>
  );
}
