/**
 * State of the code debugger, per board: where the program shall stop, what the board reported last and the
 * course of its numeric variables. Breakpoints belong to the session, not to the project.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { DebugAction, DebugReport } from '@notreda/simulation';

export interface VariableCourse {
  time: readonly number[];
  value: readonly number[];
}

export interface BoardDebug {
  /** Lines the user marked. */
  breakpoints: readonly number[];
  /** The board reports its variables (the debug tab is open or there is a breakpoint). */
  watching: boolean;
  report: DebugReport | null;
  /** Course of every numeric variable since the run started, by name. */
  courses: Readonly<Record<string, VariableCourse>>;
  /** Variables drawn in the graph. */
  drawn: readonly string[];
  /** Number of the last command; the engine carries out each number once. */
  serial: number;
}

export const EMPTY_DEBUG: BoardDebug = Object.freeze({ breakpoints: [], watching: false, report: null, courses: {}, drawn: [], serial: 0 });

/** Points kept per variable: about a minute at the pace the live view is refreshed. */
export const COURSE_LIMIT = 1200;

export const debugStore = createStore<{ boards: Readonly<Record<string, BoardDebug>> }>({ boards: {} });

export const debugOf = (boardId: string): BoardDebug => debugStore.getState().boards[boardId] ?? EMPTY_DEBUG;

export function updateDebug(boardId: string, patch: Partial<BoardDebug>): BoardDebug {
  const next = { ...debugOf(boardId), ...patch };
  debugStore.setState((state) => ({ boards: { ...state.boards, [boardId]: next } }));
  return next;
}

/** What the engine is told about a board; "off" ends the watching. */
export function debugRequest(board: BoardDebug, action?: DebugAction): string {
  if (!board.watching) return 'off';
  return JSON.stringify({ lines: board.breakpoints, serial: board.serial, ...(action ? { action } : {}) });
}

function parseReport(text: unknown): DebugReport | null {
  if (typeof text !== 'string') return null;
  try {
    const value = JSON.parse(text) as DebugReport;
    return typeof value === 'object' && value !== null && Array.isArray(value.variables) ? value : null;
  } catch {
    return null;
  }
}

function extend(course: VariableCourse | undefined, time: number, value: number): VariableCourse {
  // A run that starts again counts from zero: the old course ends.
  if (!course || (course.time[course.time.length - 1] ?? 0) > time) return { time: [time], value: [value] };
  if (course.time[course.time.length - 1] === time) return course;
  const from = course.time.length >= COURSE_LIMIT ? course.time.length - COURSE_LIMIT + 1 : 0;
  return { time: [...course.time.slice(from), time], value: [...course.value.slice(from), value] };
}

/** Takes in what the boards of the circuit reported about their programs. */
export function absorbDebugStates(components: Readonly<Record<string, { state?: Record<string, unknown> }>> | undefined, time: number): void {
  if (!components) return;
  let boards: Record<string, BoardDebug> | null = null;
  for (const [componentId, { state }] of Object.entries(components)) {
    const board = debugStore.getState().boards[componentId];
    if (!board?.watching) continue;
    const report = parseReport(state?.debug);
    if (!report) continue;
    const courses = { ...board.courses };
    for (const { name, number } of report.variables) if (number !== undefined) courses[name] = extend(courses[name], time, number);
    boards ??= { ...debugStore.getState().boards };
    boards[componentId] = { ...board, report, courses };
  }
  if (boards) debugStore.setState({ boards });
}

/** A run starts or ends: nothing is known about the programs any more, the breakpoints stay. */
export function clearDebugReports(keepCourses = false): void {
  const { boards } = debugStore.getState();
  if (Object.values(boards).every((board) => board.report === null && (keepCourses || Object.keys(board.courses).length === 0))) return;
  debugStore.setState({ boards: Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, { ...board, report: null, courses: keepCourses ? board.courses : {} }])) });
}

/** Breakpoints stay with their code when lines are inserted or removed above them. */
export function shiftBreakpoints(breakpoints: readonly number[], before: string, after: string): readonly number[] {
  if (breakpoints.length === 0 || before === after) return breakpoints;
  const old = before.split('\n');
  const now = after.split('\n');
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const moved = breakpoints.flatMap((line) => {
    if (line <= head) return [line];
    if (line > old.length - tail) return [line + now.length - old.length];
    // The line itself was changed: the mark stays on it as long as there is a line.
    return line <= now.length - tail ? [line] : [];
  });
  return [...new Set(moved)].sort((a, b) => a - b);
}
