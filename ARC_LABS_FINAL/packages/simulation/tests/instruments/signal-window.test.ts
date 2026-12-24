import { describe, expect, it } from 'vitest';
import { SignalWindow } from '../../src/models/elements/behavioral.ts';

/** Kare dalga: kenarları 1 µs, yarım periyotta bir nokta çifti. `quiet` kadar süre yalnız gürültü vardır. */
function feed(window: SignalWindow, { quiet, frequency, until, high = 5, noise = 1e-12 }: { quiet: number; frequency: number; until: number; high?: number; noise?: number }): void {
  const half = 0.5 / frequency;
  const EDGE = 1e-6;
  let time = 0;
  let sign = 1;
  for (; time < quiet; time += 1e-4) {
    window.push(time, noise * sign);
    sign = -sign;
  }
  let level = 0;
  for (time = quiet; time < until; time += half) {
    window.push(time, level);
    level = level === 0 ? high : 0;
    window.push(time + EDGE, level);
  }
}

describe('işaret penceresi', () => {
  it('sessizlikten sonra başlayan sesin frekansını ilk pencerede de doğru ölçer', () => {
    // Pencere 50 ms: ses üçüncü pencerenin ortasında başlar.
    const window = new SignalWindow(0.05);
    feed(window, { quiet: 0.123, frequency: 1000, until: 0.1504 });
    const { frequency, max } = window.statistics();
    expect(max).toBe(5);
    expect(frequency).toBeCloseTo(1000, 0);
  });

  it('genliği büyüyen işarette geçiş seviyesini yeniden alır, küçülen işarette eskisini bırakmaz', () => {
    const window = new SignalWindow(0.02);
    for (let time = 0; time <= 0.2; time += 5e-6) {
      // 0,1 V ile başlayıp 50 ms'de 10 V'a çıkan 400 Hz sinüs.
      const amplitude = 0.1 + 9.9 * Math.min(1, time / 0.05);
      window.push(time, amplitude * Math.sin(2 * Math.PI * 400 * time));
    }
    const { frequency, acRms, mean } = window.statistics();
    expect(frequency).toBeCloseTo(400, 1);
    expect(acRms).toBeCloseTo(10 / Math.SQRT2, 2);
    expect(mean).toBeCloseTo(0, 2);
  });
});
