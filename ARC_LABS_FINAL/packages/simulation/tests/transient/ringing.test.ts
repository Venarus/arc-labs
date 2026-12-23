import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { problems, r } from '../helpers/parts.ts';

/**
 * A current that steps through an inductor leaves the trapezoidal rule an undamped ±v alternation from step to
 * step. The inductor and the capacitor watch for it and damp it (`elements/ringing.ts`).
 */
describe('Numerical ringing of the trapezoidal rule', () => {
  it('an inductor carrying a stepped current settles at v = R·i in few steps', () => {
    const run = bench({
      I1: [
        'dc-current-source',
        { pos: 'x', neg: '0' },
        { waveform: 'pulse', low: 0.1, high: 1, delay: 1e-3, width: 1e-3, period: 4e-3, riseTime: 1e-6, fallTime: 1e-6 },
      ],
      L1: ['inductor', { a: 'x', b: 'y' }, { inductance: 2.8e-3, seriesResistance: 1.5 }],
      R1: r('y', '0', 1),
    }).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(run.time.length).toBeLessThan(600);
    const wave = run.wave('v(x)');
    const plateau = (from: number, to: number) => Array.from(run.time).flatMap((time, k) => (time > from && time < to ? [wave[k] as number] : []));
    const [low, high] = [plateau(0.1e-3, 0.99e-3), plateau(1.3e-3, 1.99e-3)];
    expect(Math.max(...low.map((value) => Math.abs(value - 0.25)))).toBeLessThan(2e-3);
    expect(Math.max(...high.map((value) => Math.abs(value - 2.5)))).toBeLessThan(0.02);
  });
});
