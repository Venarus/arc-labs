/**
 * The last minutes of a live run, frame by frame, so that the user can go back to the moment something went
 * wrong and look at every value there. The frames are states that were shown; nothing is computed again.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { SimulationResult } from '@notreda/shared';
import type { ComponentVisualState } from '@notreda/simulation';
import type { BoardDebug } from './debugging';
import type { Strain } from './strain';

export interface Frame {
  time: number;
  result: SimulationResult;
  visuals: Readonly<Record<string, ComponentVisualState>>;
  strain: Readonly<Record<string, Strain>>;
  debug: Readonly<Record<string, BoardDebug>>;
}

export interface RecorderState {
  frames: readonly Frame[];
  /** Index of the frame that is shown; null while the run itself is shown. */
  cursor: number | null;
}

/** About a minute of a run at the pace of the live view. */
export const FRAME_LIMIT = 1500;

export const recorderStore = createStore<RecorderState>({ frames: [], cursor: null });

export function recordFrame(frame: Frame): void {
  const { frames } = recorderStore.getState();
  const last = frames[frames.length - 1];
  // A restarted run counts from zero again: what was before belongs to another circuit.
  const kept = last && last.time > frame.time ? [] : frames.length >= FRAME_LIMIT ? frames.slice(frames.length - FRAME_LIMIT + 1) : frames;
  recorderStore.setState({ frames: last?.time === frame.time ? [...kept.slice(0, -1), frame] : [...kept, frame], cursor: null });
}

export function clearFrames(): void {
  if (recorderStore.getState().frames.length > 0 || recorderStore.getState().cursor !== null) recorderStore.setState({ frames: [], cursor: null });
}

/** Index of the frame that shows a moment: the last one that is not later. */
export function frameAt(frames: readonly Frame[], time: number): number {
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((frames[middle]?.time ?? 0) <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

let display: ((frame: Frame) => void) | null = null;

/** The simulation service takes over a recorded moment while it is active. */
export function setFrameDisplay(next: ((frame: Frame) => void) | null): void {
  display = next;
}

export function displayFrame(frame: Frame): void {
  display?.(frame);
}
