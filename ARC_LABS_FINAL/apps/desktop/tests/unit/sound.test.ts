import { describe, expect, it } from 'vitest';
import { soundsOf } from '../../src/integration/simulation/sounds';

describe('sound of the circuit', () => {
  it('plays what sounds, at its frequency, and nothing that cannot be heard', () => {
    expect(soundsOf({ a: { buzzerActive: true, buzzerFrequency: 2300 }, b: { buzzerActive: false, buzzerFrequency: 440 }, c: {}, d: { buzzerActive: true, buzzerFrequency: 12 }, e: { buzzerActive: true, buzzerFrequency: 25_000 } })).toEqual({ a: 2300 });
  });

  it('plays a handful of parts at a time', () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`b${index}`, { buzzerActive: true, buzzerFrequency: 400 + index }]));
    expect(Object.keys(soundsOf(many))).toHaveLength(6);
  });
});
