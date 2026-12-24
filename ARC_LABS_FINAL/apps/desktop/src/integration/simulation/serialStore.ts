/** What the boards of the last run wrote on their serial lines, for everything outside of the workbench. */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { SerialLog } from './serialLog';

export const serialStore = createStore<{ logs: Readonly<Record<string, SerialLog>> }>({ logs: {} });
