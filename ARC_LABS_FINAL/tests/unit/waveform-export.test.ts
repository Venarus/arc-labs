/**
 * CSV export of the simulation workspace (apps/desktop/src/integration/simulation/waveformExport):
 * RFC 4180 quoting and line ends, exact numbers, shared or separate time columns, and file names.
 */
import { describe, expect, it } from 'vitest';
import { csvTable, fileStem, quoteCsv, scopeCsv } from '../../apps/desktop/src/integration/simulation/waveformExport';

describe('CSV tables', () => {
  it('writes one header row and CR LF line ends; fields with a comma, a quote or a line break are quoted', () => {
    expect(quoteCsv('V(N1)')).toBe('V(N1)');
    expect(quoteCsv('a,b')).toBe('"a,b"');
    expect(quoteCsv('say "hi"')).toBe('"say ""hi"""');
    expect(quoteCsv('two\nlines')).toBe('"two\nlines"');
    expect(csvTable([{ header: 'x', values: [1, 2] }, { header: 'y,z', values: [3, 4] }])).toBe('x,"y,z"\r\n1,3\r\n2,4\r\n');
    expect(csvTable([])).toBe('');
  });

  it('numbers read back to the same double; values that are not finite are empty cells', () => {
    const values = [0.1 + 0.2, 1e-12, -4.999999999999999, 123456789.123, Number.NaN, Number.POSITIVE_INFINITY];
    const text = csvTable([{ header: 'v', values }]);
    // Header first; the last element after the final CR LF is empty.
    const cells = text.split('\r\n').slice(1, -1);
    expect(cells.slice(0, 4).map(Number)).toEqual(values.slice(0, 4));
    expect(cells.slice(4)).toEqual(['', '']);
  });

  it('a shorter column leaves its remaining cells empty', () => {
    expect(csvTable([{ header: 'a', values: [1, 2, 3] }, { header: 'b', values: [9] }])).toBe('a,b\r\n1,9\r\n2,\r\n3,\r\n');
  });
});

describe('oscilloscope traces', () => {
  it('channels with the same samples share one time column', () => {
    const time = new Float64Array([0, 1e-3, 2e-3]);
    const csv = scopeCsv([
      { label: 'CH1 A1.d13', time, values: new Float64Array([0, 5, 0]) },
      { label: 'CH2 R1.2', time: Float64Array.from(time), values: new Float64Array([1, 2, 3]) },
    ]);
    expect(csv).toBe('t (s),CH1 A1.d13 (V),CH2 R1.2 (V)\r\n0,0,1\r\n0.001,5,2\r\n0.002,0,3\r\n');
  });

  it('channels with different samples get a time column each', () => {
    const csv = scopeCsv([
      { label: 'CH1', time: [0, 1], values: [1, 2] },
      { label: 'CH2', time: [0, 2], values: [3, 4] },
    ]);
    expect(csv.split('\r\n')[0]).toBe('CH1 t (s),CH1 (V),CH2 t (s),CH2 (V)');
    expect(scopeCsv([])).toBe('');
  });
});

describe('file names', () => {
  it('replaces characters a file system refuses and keeps a fallback for an empty name', () => {
    expect(fileStem('Proje: A/B "test"', 'x')).toBe('Proje- A-B -test-');
    expect(fileStem('   ', 'yedek')).toBe('yedek');
    expect(fileStem('a'.repeat(200), 'x')).toHaveLength(80);
  });
});
