/**
 * What the parts show in the newest result - pixels, segments, lamps - for the 3D view of the shell.
 *
 * The shared contract carries numbers and short texts per part; pictures are larger. The adapter of the
 * simulation module copies them here while the module is active, and the shell reads them from here
 * without knowing the module's service.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { RunSnapshot } from './service';

/** `time` is the simulated time of the run in seconds, null without one. */
export const visualsStore = createStore<{ visuals: RunSnapshot['visuals']; strain: RunSnapshot['strain']; time: number | null }>({ visuals: {}, strain: {}, time: null });
