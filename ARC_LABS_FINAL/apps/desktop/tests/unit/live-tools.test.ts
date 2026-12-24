/** Breakpoints that follow their code, the serial plotter, the recorder and the protocol roles. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { SimulationResult } from '@notreda/shared';
import { absorbDebugStates, clearDebugReports, debugOf, debugRequest, shiftBreakpoints, updateDebug } from '../../src/integration/simulation/debugging';
import { clearFrames, FRAME_LIMIT, frameAt, recordFrame, recorderStore } from '../../src/integration/simulation/recorder';
import type { SerialLine } from '../../src/integration/simulation/serialLog';
import { serialTracks, valuesOfLine } from '../../src/integration/simulation/serialPlot';

describe('breakpoints', () => {
  const before = 'a\nb\nc\nd';
  it('move with the lines below an insertion and stay above it', () => {
    expect(shiftBreakpoints([1, 3, 4], before, 'a\nb\nneu\nneu\nc\nd')).toEqual([1, 5, 6]);
    expect(shiftBreakpoints([1, 4], before, 'a\nd')).toEqual([1, 2]);
  });
  it('stay on a line that is only changed and go with one that is deleted', () => {
    expect(shiftBreakpoints([2], before, 'a\nbb\nc\nd')).toEqual([2]);
    expect(shiftBreakpoints([2, 3], before, 'a\nd')).toEqual([]);
    const same = [1, 2];
    expect(shiftBreakpoints(same, before, before)).toBe(same);
  });
});

describe('debug states', () => {
  const report = (value: number) => ({ u1: { state: { debug: JSON.stringify({ halted: false, waiting: false, line: 4, calls: ['loop'], stops: [], serial: 0, variables: [{ name: 'x', type: 'int', text: String(value), number: value, scope: 'global' }] }) } } });
  it('are taken in only while the board is watched and give a course', () => {
    absorbDebugStates(report(1), 0.1);
    expect(debugOf('u1').report).toBeNull();
    updateDebug('u1', { watching: true });
    absorbDebugStates(report(1), 0.1);
    absorbDebugStates(report(3), 0.2);
    expect(debugOf('u1').courses.x).toEqual({ time: [0.1, 0.2], value: [1, 3] });
    // The board started again: its clock begins at zero.
    absorbDebugStates(report(7), 0.05);
    expect(debugOf('u1').courses.x).toEqual({ time: [0.05], value: [7] });
    absorbDebugStates({ u1: { state: { debug: 'kein JSON' } } }, 0.3);
    expect(debugOf('u1').report?.variables[0]?.text).toBe('7');
    clearDebugReports();
    expect(debugOf('u1')).toMatchObject({ report: null, courses: {}, watching: true });
  });
  it('tell the engine lines and commands, or that nobody looks any more', () => {
    updateDebug('u2', { watching: true, breakpoints: [4], serial: 2 });
    expect(JSON.parse(debugRequest(debugOf('u2'), 'step'))).toEqual({ lines: [4], serial: 2, action: 'step' });
    updateDebug('u2', { watching: false });
    expect(debugRequest(debugOf('u2'))).toBe('off');
  });
});

const line = (time: number, text: string, kind: SerialLine['kind'] = 'rx'): SerialLine => ({ time, text, kind }) as SerialLine;

describe('serial plotter', () => {
  it('reads plain, separated and named numbers', () => {
    expect(valuesOfLine('12, 7.5\t-3')).toEqual([{ name: null, value: 12 }, { name: null, value: 7.5 }, { name: null, value: -3 }]);
    expect(valuesOfLine('isik: 512 nem=43%')).toEqual([{ name: 'isik', value: 512 }, { name: 'nem', value: 43 }]);
    expect(valuesOfLine('Sicaklik:23.5C')).toEqual([{ name: 'Sicaklik', value: 23.5 }]);
  });
  it('leaves sentences alone', () => {
    expect(valuesOfLine('Hazir')).toBeNull();
    expect(valuesOfLine('3 kez denendi')).toBeNull();
    expect(valuesOfLine('durum:acik')).toBeNull();
    expect(valuesOfLine('')).toBeNull();
  });
  it('makes one curve per name or column over the time', () => {
    const tracks = serialTracks([line(0, 'Hazir'), line(0.1, 'a:1 b:2'), line(0.2, 'a:3 b:4'), line(0.25, 'x', 'tx')]);
    expect(tracks).toEqual([{ name: 'a', x: [0.1, 0.2], y: [1, 3] }, { name: 'b', x: [0.1, 0.2], y: [2, 4] }]);
  });
});

describe('recorder', () => {
  const frame = (time: number) => ({ time, result: { requestId: String(time) } as unknown as SimulationResult, visuals: {}, strain: {}, debug: {} });
  beforeEach(() => clearFrames());
  it('finds the moment that is not later than the wanted one', () => {
    for (const time of [0, 0.5, 1, 2]) recordFrame(frame(time));
    const { frames } = recorderStore.getState();
    expect(frameAt(frames, 0.9)).toBe(1);
    expect(frameAt(frames, 1)).toBe(2);
    expect(frameAt(frames, 9)).toBe(3);
    expect(frameAt(frames, -1)).toBe(0);
  });
  it('keeps the newest frames and begins again with a new run', () => {
    for (let index = 0; index < FRAME_LIMIT + 5; index += 1) recordFrame(frame(index));
    expect(recorderStore.getState().frames).toHaveLength(FRAME_LIMIT);
    expect(recorderStore.getState().frames[0]?.time).toBe(5);
    recordFrame(frame(0.1));
    expect(recorderStore.getState().frames).toHaveLength(1);
  });
});
