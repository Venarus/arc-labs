import { describe, expect, it } from 'vitest';
import { FunctionalElement } from '../../src/models/elements/functional.ts';
import { AnalogSystem } from '../../src/solver/analogSystem.ts';
import { Circuit } from '../../src/solver/circuit.ts';
import { DEFAULT_NUMERICAL_OPTIONS } from '../../src/shared/options.ts';

/**
 * Akım sınırı olan 5 V kaynak: sınırda düz, 5 V'un üstünde kesik. Newton düz bölgeden kesik bölgeye, oradan
 * yeniden sıfıra düşer ve ikisi arasında gidip gelir. Çözümü elle bulmak kolaydır: V = 5 V − I·0,2 Ω.
 */
function limitedSource(loadOhms: number): AnalogSystem {
  const circuit = new Circuit();
  const out = circuit.addNode('out');
  circuit.addElement(
    new FunctionalElement('S1', 'S1', 'limited-source', [out, 0], ['out', 'gnd'], {
      currents(f) {
        const wanted = Math.max(0, (5 - f.v(0, 1)) / 0.2);
        f.flow(1, 0, Math.tanh(wanted));
        f.resistor(0, 1, loadOhms);
      },
    }),
  );
  return new AnalogSystem(circuit, DEFAULT_NUMERICAL_OPTIONS);
}

describe('Sahte geçici çözüm', () => {
  it('Newton salındığında çözümü bulur', () => {
    const system = limitedSource(1000);
    expect(system.newton(200).converged).toBe(false);
    system.x.fill(0);
    expect(system.relax(200).converged).toBe(true);
    // Yük 5 mA çeker; kaynak direncindeki düşüm yaklaşık 1 mV'tur.
    expect(system.x[0]).toBeCloseTo(4.999, 4);
    expect(system.diagonalGmin).toBe(0);
  });

  it('akım sınırındaki çözümü de bulur', () => {
    const system = limitedSource(1);
    expect(system.relax(200).converged).toBe(true);
    // 1 A sınırı, 1 Ω yük: V ≈ 1 V.
    expect(system.x[0]).toBeCloseTo(1, 3);
  });
});
