import { describe, expect, it } from 'vitest';
import { arrowSpeed, formatReading, logicLevel, voltageColor } from '../src/schematic/live';

describe('the running circuit on the sheet', () => {
  it('names logic levels and leaves the space between them open', () => {
    expect(logicLevel(5)).toBe('high');
    expect(logicLevel(0.1)).toBe('low');
    expect(logicLevel(undefined)).not.toBe('high');
  });

  it('writes readings the way they are spoken', () => {
    expect(formatReading(0.0123, 'A', 'tr-TR')).toMatch(/12,3\s?mA/);
    expect(formatReading(4.98, 'V', 'en-US')).toMatch(/4\.98\s?V/);
    expect(formatReading(undefined, 'V', 'tr-TR')).not.toMatch(/NaN|undefined/);
  });

  it('colours by voltage and moves arrows by current', () => {
    expect(voltageColor(5, 5, '#888888')).not.toBe(voltageColor(-5, 5, '#888888'));
    expect(arrowSpeed(-0.01)).toBe(-arrowSpeed(0.01));
    expect(arrowSpeed(0.1)).toBeGreaterThan(arrowSpeed(0.001));
  });
});
