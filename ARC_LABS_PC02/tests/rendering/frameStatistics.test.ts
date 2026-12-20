import { describe, expect, it } from 'vitest';
import { FrameStatistics } from '../../src/rendering/FrameStatistics';

/**
 * The renderer draws on demand. Its statistics therefore have to be read against the current
 * time: frames that were drawn a while ago must not be reported as the present frame rate.
 * (The preview once kept showing the rate of the last camera animation while the viewport was
 * idle, because the last second was measured back from the newest frame instead of from now.)
 */

/** Records `count` frames, `stepMs` apart, starting at `startMs`. Returns the time of the last one. */
function recordRun(statistics: FrameStatistics, startMs: number, count: number, stepMs: number, cpuMs = 1): number {
  let time = startMs;
  for (let index = 0; index < count; index += 1) {
    time = startMs + index * stepMs;
    statistics.record(time, cpuMs);
  }
  return time;
}

describe('frame statistics of the on-demand renderer', () => {
  it('counts the frames of the last second before now, not before the newest frame', () => {
    const statistics = new FrameStatistics();
    // 50 frames, 20 ms apart: 0, 20, ... 980.
    const last = recordRun(statistics, 0, 50, 20);
    expect(last).toBe(980);

    const during = statistics.summarize(985);
    expect(during.frames).toBe(50);
    expect(during.frameIntervalMs).toBeCloseTo(20, 9);

    // Half a second later only the frames from 495 ms on are inside the window: 500 ... 980.
    const fading = statistics.summarize(1495);
    expect(fading.frames).toBe(25);
    expect(fading.frameIntervalMs).toBeCloseTo(20, 9);

    // More than a second after the last frame nothing is left.
    const idle = statistics.summarize(1985);
    expect(idle).toEqual({ frames: 0, frameIntervalMs: 0, cpuTimeMs: 0 });
    expect(statistics.totalFrames).toBe(50);
  });

  it('reports an idle viewport as idle, however much was drawn before', () => {
    const statistics = new FrameStatistics();
    const last = recordRun(statistics, 10_000, 400, 1000 / 75);
    expect(statistics.summarize(last + 5).frames).toBeGreaterThanOrEqual(74);
    expect(statistics.summarize(last + 1001).frames).toBe(0);
    expect(statistics.summarize(last + 60_000)).toEqual({ frames: 0, frameIntervalMs: 0, cpuTimeMs: 0 });
    expect(statistics.totalFrames).toBe(400);
  });

  it('measures the frame time of runs of frames and leaves the pauses between redraws out', () => {
    const statistics = new FrameStatistics();
    recordRun(statistics, 0, 3, 10); // 0, 10, 20
    recordRun(statistics, 600, 3, 10); // 600, 610, 620 after a pause of 580 ms
    const summary = statistics.summarize(700);
    expect(summary.frames).toBe(6);
    expect(summary.frameIntervalMs).toBeCloseTo(10, 9);
  });

  it('states no frame time for single redraws', () => {
    const statistics = new FrameStatistics();
    statistics.record(0, 2);
    expect(statistics.summarize(5)).toEqual({ frames: 1, frameIntervalMs: 0, cpuTimeMs: 2 });
    statistics.record(400, 4);
    // Two redraws 400 ms apart are two events, not a frame rate of 2.5.
    expect(statistics.summarize(405)).toEqual({ frames: 2, frameIntervalMs: 0, cpuTimeMs: 3 });
  });

  it('averages the CPU time over the frames of the window only', () => {
    const statistics = new FrameStatistics();
    statistics.record(0, 1);
    statistics.record(10, 2);
    statistics.record(20, 3);
    expect(statistics.summarize(25).cpuTimeMs).toBeCloseTo(2, 9);
    statistics.record(2000, 10);
    expect(statistics.summarize(2005)).toEqual({ frames: 1, frameIntervalMs: 0, cpuTimeMs: 10 });
  });

  it('ignores frames whose time stamps do not advance', () => {
    const statistics = new FrameStatistics();
    // An immediate redraw can carry a time stamp that is not later than the frame before it.
    for (const time of [100, 110, 110, 108, 120]) {
      statistics.record(time, 1);
    }
    const summary = statistics.summarize(125);
    expect(summary.frames).toBe(5);
    // Intervals from the newest frame backwards: 12, -2 (ignored), 0 (ignored), 10.
    expect(summary.frameIntervalMs).toBeCloseTo(11, 9);
  });

  it('keeps working beyond its capacity and honours a custom window', () => {
    const statistics = new FrameStatistics({ capacity: 8, windowMs: 100, contiguousGapMs: 30 });
    const last = recordRun(statistics, 0, 20, 5); // 0 ... 95
    expect(last).toBe(95);
    expect(statistics.totalFrames).toBe(20);
    const summary = statistics.summarize(96);
    expect(summary.frames).toBe(8); // only the newest eight are remembered
    expect(summary.frameIntervalMs).toBeCloseTo(5, 9);
    // Window of 100 ms: at 190 ms the frames from 90 ms on remain (90, 95).
    expect(statistics.summarize(190).frames).toBe(2);
    expect(statistics.summarize(196).frames).toBe(0);

    statistics.reset();
    expect(statistics.totalFrames).toBe(0);
    expect(statistics.summarize(96)).toEqual({ frames: 0, frameIntervalMs: 0, cpuTimeMs: 0 });
  });
});
