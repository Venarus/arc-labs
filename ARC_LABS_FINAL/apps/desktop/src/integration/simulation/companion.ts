/**
 * Something outside the circuit that moves with a live run - the car on its track. It hears the state of the
 * parts more often than the screen is painted and answers with what their sensors measure.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ParameterValue } from '@notreda/shared';
import type { ComponentVisualState } from '@notreda/simulation';

export interface LiveInput {
  componentId: string;
  parameters: Readonly<Record<string, ParameterValue>>;
  /** Text for the serial line of a board, one character per byte. */
  serial?: string;
}

export interface Companion {
  /** Programs that boards run in place of their own while it is there. The project keeps what it has. */
  programs?: Readonly<Record<string, string>>;
  /** How often it wants to hear of the run (ms of the clock on the wall). */
  intervalMs: number;
  /** The run begins at time 0. */
  begin(): readonly LiveInput[];
  advance(components: Readonly<Record<string, { visual?: ComponentVisualState }>>, time: number): readonly LiveInput[];
}

/** The companion of the next live run; `run` is counted up to start a running one again. */
export const companionStore = createStore<{ companion: Companion | null; run: number }>({ companion: null, run: 0 });
