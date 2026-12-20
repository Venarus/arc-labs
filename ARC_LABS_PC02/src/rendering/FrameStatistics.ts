/**
 * Bookkeeping of rendered frames: when each frame was drawn and what it cost on the CPU.
 *
 * The renderer draws on demand, so "frames per second" has to be read against the current
 * time: a viewport that drew sixty frames and then went idle has rendered sixty frames per
 * second for one second and none afterwards. The bookkeeping lives apart from the WebGL
 * renderer so that this can be tested without a graphics context.
 */

export interface FrameWindowStatistics {
  /** Frames rendered within the window before `nowMs`. 0 while nothing is drawn. */
  frames: number;
  /**
   * Mean time between consecutive frames of the window in milliseconds. Gaps of
   * `contiguousGapMs` or more are pauses between redraws, not frame times, and are left out.
   * 0 when the window holds fewer than two consecutive frames.
   */
  frameIntervalMs: number;
  /** Mean CPU time of the frames of the window in milliseconds. 0 when the window is empty. */
  cpuTimeMs: number;
}

export interface FrameStatisticsOptions {
  /** Number of frames remembered. Has to cover one window at the highest display rate. */
  capacity?: number;
  /** Length of the window in milliseconds. */
  windowMs?: number;
  /** Two frames further apart than this do not belong to the same run of frames. */
  contiguousGapMs?: number;
}

const DEFAULT_CAPACITY = 512;
const DEFAULT_WINDOW_MS = 1000;
const DEFAULT_CONTIGUOUS_GAP_MS = 250;

export class FrameStatistics {
  private readonly frameTimes: Float64Array;
  private readonly cpuTimes: Float64Array;
  private readonly capacity: number;
  private readonly windowMs: number;
  private readonly contiguousGapMs: number;
  private stored = 0;
  private cursor = 0;
  private total = 0;

  constructor(options: FrameStatisticsOptions = {}) {
    this.capacity = Math.max(2, Math.floor(options.capacity ?? DEFAULT_CAPACITY));
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.contiguousGapMs = options.contiguousGapMs ?? DEFAULT_CONTIGUOUS_GAP_MS;
    this.frameTimes = new Float64Array(this.capacity);
    this.cpuTimes = new Float64Array(this.capacity);
  }

  /** Frames recorded since creation (or the last `reset()`), not limited by the capacity. */
  get totalFrames(): number {
    return this.total;
  }

  /**
   * Records a rendered frame.
   * @param timeMs    time of the frame on the clock that `summarize()` is asked with
   * @param cpuTimeMs CPU time spent on the frame
   */
  record(timeMs: number, cpuTimeMs: number): void {
    this.frameTimes[this.cursor] = timeMs;
    this.cpuTimes[this.cursor] = cpuTimeMs;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.stored = Math.min(this.capacity, this.stored + 1);
    this.total += 1;
  }

  /** Statistics of the frames rendered during the window that ends at `nowMs`. */
  summarize(nowMs: number): FrameWindowStatistics {
    let frames = 0;
    let intervalSum = 0;
    let intervalCount = 0;
    let cpuSum = 0;
    let newerTime = 0;
    for (let step = 0; step < this.stored; step += 1) {
      const index = (this.cursor - 1 - step + 2 * this.capacity) % this.capacity;
      const time = this.frameTimes[index] as number;
      if (nowMs - time > this.windowMs) {
        break;
      }
      if (frames > 0) {
        const interval = newerTime - time;
        if (interval > 0 && interval < this.contiguousGapMs) {
          intervalSum += interval;
          intervalCount += 1;
        }
      }
      frames += 1;
      cpuSum += this.cpuTimes[index] as number;
      newerTime = time;
    }
    return {
      frames,
      frameIntervalMs: intervalCount > 0 ? intervalSum / intervalCount : 0,
      cpuTimeMs: frames > 0 ? cpuSum / frames : 0,
    };
  }

  reset(): void {
    this.stored = 0;
    this.cursor = 0;
    this.total = 0;
  }
}
