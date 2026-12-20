/**
 * Çıkış bileşenleri: DC motor, buzzer, röle, yedi parçalı gösterge ve ULN2003A.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine } from '../../src/index.ts';
import type { ParameterMap, Project, SimulationRequest, SimulationResult } from '../../src/index.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'models-outputs';

async function runEngine(project: Project, analysis: SimulationRequest['analysis'], extra: Partial<SimulationRequest> = {}): Promise<SimulationResult> {
  const engine = createSimulationEngine();
  try {
    engine.loadProject(project);
    return await engine.run({ schemaVersion: SCHEMA_VERSION, analysis, ...extra });
  } finally {
    engine.dispose();
  }
}

function firstCrossing(time: ArrayLike<number>, values: ArrayLike<number>, level: number, after: number): number {
  for (let i = 1; i < time.length; i++) {
    if ((time[i - 1] as number) < after) continue;
    const a = (values[i - 1] as number) - level;
    const b = (values[i] as number) - level;
    if (a * b <= 0 && a !== b) return (time[i - 1] as number) + (((time[i] as number) - (time[i - 1] as number)) * a) / (a - b);
  }
  return Number.NaN;
}

describe('DC motor', () => {
  const R = 5;
  const L = 2e-3;
  const K = 5.5e-3;
  const J = 2e-6;
  const B = 5e-7;
  const V = 6;
  const motor = (voltage = V) =>
    new ProjectBuilder('motor')
      .add('V1', 'dc-voltage-source', { voltage })
      .add('M1', 'dc-motor')
      .connect('a', ['V1.pos', 'M1.pos'])
      .ground(['V1.neg', 'M1.neg'])
      .build();
  const speedSteady = (K * V) / (R * B + K * K);

  it('kararlı durum: hız ve akım', () => {
    const solution = solveDc(motor());
    const component = solution.output.snapshot?.components.M1;
    recordAccuracy(SUITE, 'DC motor kararlı hız', speedSteady, component?.quantities.speed ?? Number.NaN, {
      relative: 1e-9,
      unit: 'rad/s',
      source: 'ω = k·V/(R·b + k²)',
    });
    recordAccuracy(SUITE, 'DC motor kararlı akım', (B * speedSteady) / K, solution.i('M1', 'pos'), {
      relative: 1e-9,
      unit: 'A',
      source: 'i = b·ω/k',
    });
    expect(component?.visual?.motorDirection).toBe(1);
    expect(component?.visual?.motorSpeed).toBeCloseTo(speedSteady, 6);
    expect(solveDc(motor(-V)).output.snapshot?.components.M1?.visual?.motorDirection).toBe(-1);
    expect(solveDc(motor(0)).output.snapshot?.components.M1?.visual?.motorDirection).toBe(0);
  });

  it('basamak yanıtı: ikinci derece doğrusal sistemin kapalı biçimli çözümü', () => {
    const solution = solveTransient(
      motor(),
      { stopTime: 1.5, startMode: 'initial-conditions' },
      { probes: [{ kind: 'component-current', componentId: 'M1', id: 'i' }] },
    );
    expect(solution.output.ok).toBe(true);
    // x' = A·x + B·V, A = [[−R/L, −k/L], [k/J, −b/J]]; ω(0) = ω'(0) = 0
    const trace = -R / L - B / J;
    const determinant = (R * B + K * K) / (L * J);
    const root = Math.sqrt(trace * trace - 4 * determinant);
    const fast = (trace - root) / 2;
    const slow = (trace + root) / 2;
    const speedAt = (t: number): number => speedSteady * (1 - (fast * Math.exp(slow * t) - slow * Math.exp(fast * t)) / (fast - slow));
    // Akım, mekanik denklemden: i = (J·ω' + b·ω)/k
    const currentAt = (t: number): number => {
      const derivative = (speedSteady * -(fast * slow * Math.exp(slow * t) - slow * fast * Math.exp(fast * t))) / (fast - slow);
      return (J * derivative + B * speedAt(t)) / K;
    };
    for (const t of [0.01, 0.1, 0.3, 1.0]) {
      recordAccuracy(SUITE, `DC motor akımı i(${t} s)`, currentAt(t), solution.at('i', t), {
        relative: 2e-3,
        unit: 'A',
        source: 'İkinci derece (R–L, J–b) sistemin özdeğer çözümü',
      });
    }
    const final = solution.output.snapshot?.components.M1?.quantities.speed ?? Number.NaN;
    recordAccuracy(SUITE, 'DC motor hızı ω(1,5 s)', speedAt(1.5), final, {
      relative: 2e-3,
      unit: 'rad/s',
      source: 'İkinci derece sistemin özdeğer çözümü',
    });
  });
});

describe('buzzer', () => {
  it('anma akımı ve ses eşiği', () => {
    const build = (voltage: number) =>
      new ProjectBuilder('buzzer').add('V1', 'dc-voltage-source', { voltage }).add('BZ1', 'buzzer').connect('a', ['V1.pos', 'BZ1.pos']).ground(['V1.neg', 'BZ1.neg']).build();
    const on = solveDc(build(5));
    recordAccuracy(SUITE, 'Buzzer anma akımı (5 V)', 0.03, on.i('BZ1', 'pos'), { relative: 1e-12, unit: 'A', source: 'V/R, R = V_anma/I_anma' });
    expect(on.output.snapshot?.components.BZ1?.visual).toEqual({ buzzerActive: true, buzzerFrequency: 2300 });
    expect(solveDc(build(2)).output.snapshot?.components.BZ1?.visual).toEqual({ buzzerActive: false });
  });
});

describe('röle', () => {
  function relayCircuit(coilVoltage: number, parameters: ParameterMap = {}) {
    return new ProjectBuilder('relay')
      .add('VC', 'voltage-source', { voltage: coilVoltage })
      .add('VL', 'dc-voltage-source', { voltage: 12 })
      .add('K1', 'relay', parameters)
      .add('RL', 'resistor', { resistance: 120 })
      .connect('coil', ['VC.pos', 'K1.coil1'])
      .connect('supply', ['VL.pos', 'RL.a'])
      .connect('sw', ['RL.b', 'K1.com'])
      .ground(['VC.neg', 'VL.neg', 'K1.coil2', 'K1.no'])
      .build();
  }

  it('çekili ve bırakılmış durumda kontak konumu ve yük akımı', () => {
    const energized = solveDc(relayCircuit(5));
    recordAccuracy(SUITE, 'Röle çekili: yük akımı', 12 / 120.05, energized.i('RL', 'a'), { relative: 1e-9, unit: 'A', source: '12 V/(120 Ω + 50 mΩ kontak)' });
    recordAccuracy(SUITE, 'Röle bobin akımı', 5 / 70, energized.i('K1', 'coil1'), { relative: 1e-9, unit: 'A', source: 'V/R_bobin' });
    expect(energized.output.snapshot?.components.K1?.visual?.relayEnergized).toBe(true);
    const released = solveDc(relayCircuit(3));
    expect(released.output.snapshot?.components.K1?.state.contact).toBe('nc');
    expect(Math.abs(released.i('RL', 'a'))).toBeLessThan(1e-7);
  });

  it('histerezis: çekme 3,75 V, bırakma 0,5 V', async () => {
    const switching = async (start: number, stop: number): Promise<number> => {
      const result = await runEngine(
        relayCircuit(0),
        { type: 'dc-sweep', sourceComponentId: 'VC', start, stop, points: 501 },
        { probes: [{ kind: 'node-voltage', nodeId: 'sw', id: 'sw' }] },
      );
      const values = result.sweep?.signals.find((signal) => signal.id === 'sw')?.values ?? new Float64Array(0);
      const initially = (values[0] as number) > 6;
      for (let i = 1; i < values.length; i++) if ((values[i] as number) > 6 !== initially) return result.sweep?.values[i] as number;
      return Number.NaN;
    };
    recordAccuracy(SUITE, 'Röle çekme gerilimi (artan tarama)', 3.75, await switching(0, 5), { absolute: 0.0101, unit: 'V', source: 'Yapılandırılan çekme gerilimi (10 mV adım)' });
    recordAccuracy(SUITE, 'Röle bırakma gerilimi (azalan tarama)', 0.5, await switching(5, 0), { absolute: 0.0101, unit: 'V', source: 'Yapılandırılan bırakma gerilimi (10 mV adım)' });
  });

  it('bobin akımı L/R zaman sabitiyle yükselir; kontak çekme akımına ulaşıldığında kapanır', () => {
    const project = relayCircuit(0);
    Object.assign(project.components.find((component) => component.id === 'VC')?.parameters as ParameterMap, {
      waveform: 'pulse',
      low: 0,
      high: 5,
      delay: 1e-3,
      riseTime: 1e-6,
      fallTime: 1e-6,
      width: 1,
      period: 2,
    });
    const solution = solveTransient(
      project,
      { stopTime: 5e-3 },
      {
        probes: [
          { kind: 'node-voltage', nodeId: 'sw', id: 'sw' },
          { kind: 'component-current', componentId: 'K1', pinId: 'coil1', id: 'coil' },
        ],
      },
    );
    expect(solution.output.ok).toBe(true);
    const tau = 0.05 / 70;
    // Kaynak 1 µs'de doğrusal yükselir: üstel yanıt ≈ rampa süresinin yarısı kadar gecikir.
    const expected = 1e-3 + 0.5e-6 + tau * Math.log(1 / (1 - 3.75 / 5));
    recordAccuracy(SUITE, 'Röle kontak kapanma anı', expected, firstCrossing(solution.time, solution.wave('sw'), 6, 0), {
      absolute: 2e-6,
      unit: 's',
      source: 't₀ + (L/R)·ln(1/(1 − I_çekme·R/V))',
    });
    recordAccuracy(SUITE, 'Röle bobin akımı i(t₀ + τ)', (5 / 70) * (1 - Math.exp(-1)), solution.at('coil', 1e-3 + 0.5e-6 + tau), {
      relative: 2e-3,
      unit: 'A',
      source: '(V/R)·(1 − e⁻¹)',
    });
  });

  it('çekme gecikmesi (operateTime) uygulanır', () => {
    const project = relayCircuit(0, { operateTime: 2e-3, coilInductance: 0 });
    Object.assign(project.components.find((component) => component.id === 'VC')?.parameters as ParameterMap, {
      waveform: 'pulse',
      low: 0,
      high: 5,
      delay: 1e-3,
      riseTime: 1e-6,
      fallTime: 1e-6,
      width: 1,
      period: 2,
    });
    const solution = solveTransient(project, { stopTime: 5e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'sw', id: 'sw' }] });
    // Bobin akımı çekme eşiğini rampanın %75'inde (0,75 µs) aşar; kontak 2 ms sonra kapanır.
    recordAccuracy(SUITE, 'Röle gecikmeli kapanma anı', 1e-3 + 0.75e-6 + 2e-3, firstCrossing(solution.time, solution.wave('sw'), 6, 0), {
      absolute: 1e-6,
      unit: 's',
      source: 't(I = I_çekme) + operateTime',
    });
  });
});

describe('yedi parçalı gösterge', () => {
  function display(definition: string, lit: string[]) {
    const anode = definition.includes('anode');
    const builder = new ProjectBuilder('seven').add('V1', 'dc-voltage-source', { voltage: 5 }).add('DS1', definition);
    const supply = ['V1.pos'];
    const ground = ['V1.neg'];
    (anode ? supply : ground).push('DS1.com');
    for (const segment of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']) {
      builder.add(`R${segment}`, 'resistor', { resistance: 150 }).connect(`n${segment}`, [`R${segment}.b`, `DS1.${segment}`]);
      const active = lit.includes(segment);
      // Ortak katot: yanan parça dirençten +5 V'a; ortak anot: yanan parça dirençten toprağa.
      if (anode ? !active : active) supply.push(`R${segment}.a`);
      else ground.push(`R${segment}.a`);
    }
    return builder.connect('vcc', supply).ground(ground).build();
  }

  it('ortak katot: "3" rakamı; parça akımı anma noktasında tam 20 mA', () => {
    const solution = solveDc(display('seven-segment', ['a', 'b', 'c', 'd', 'g']));
    const component = solution.output.snapshot?.components.DS1;
    expect(component?.state.character).toBe('3');
    expect(component?.state.decimalPoint).toBe(false);
    // 5 V = V_f (2,0 V) + 20 mA · 150 Ω: LED tam anma noktasındadır.
    recordAccuracy(SUITE, 'Yedi parçalı gösterge parça akımı', 0.02, solution.i('DS1', 'a'), {
      relative: 1e-6,
      unit: 'A',
      source: 'Anma noktası: V_s = V_f + I_f·R (I_f = 20 mA)',
    });
    expect(component?.visual?.segments?.a).toBeCloseTo(1, 5);
    expect(component?.visual?.segments?.e).toBeLessThan(1e-6);
  });

  it.each([
    ['0', ['a', 'b', 'c', 'd', 'e', 'f']],
    ['1', ['b', 'c']],
    ['2', ['a', 'b', 'd', 'e', 'g']],
    ['4', ['b', 'c', 'f', 'g']],
    ['5', ['a', 'c', 'd', 'f', 'g']],
    ['6', ['a', 'c', 'd', 'e', 'f', 'g']],
    ['7', ['a', 'b', 'c']],
    ['8', ['a', 'b', 'c', 'd', 'e', 'f', 'g']],
    ['9', ['a', 'b', 'c', 'd', 'f', 'g']],
  ])('ortak anot: "%s" karakteri çözülür', (character, lit) => {
    const solution = solveDc(display('seven-segment-common-anode', lit));
    expect(solution.output.snapshot?.components.DS1?.state.character).toBe(character);
  });
});

describe('ULN2003A', () => {
  function driver(inputVoltage: number, load: number) {
    return new ProjectBuilder('uln')
      .add('VIN', 'voltage-source', { voltage: inputVoltage })
      .add('VL', 'dc-voltage-source', { voltage: 12 })
      .add('U1', 'uln2003a')
      .add('RL', 'resistor', { resistance: load })
      .connect('in', ['VIN.pos', 'U1.in1'])
      .connect('supply', ['VL.pos', 'RL.a', 'U1.com'])
      .connect('out', ['RL.b', 'U1.out1'])
      .ground(['VIN.neg', 'VL.neg', 'U1.gnd'])
      .build();
  }

  it('iletimde: Darlington doyma gerilimi ve giriş akımı beklenen aralıkta', () => {
    const solution = solveDc(driver(5, 100));
    expect(solution.output.ok).toBe(true);
    const saturation = solution.v('out');
    const inputCurrent = solution.i('U1', 'in1');
    // Darlington: V_CE(sat) ≈ V_BE + V_CE(sat) ≈ 0,7–1,1 V; giriş: (5 V − 2·V_BE)/2,7 kΩ ≈ 1,3 mA
    expect(saturation).toBeGreaterThan(0.6);
    expect(saturation).toBeLessThan(1.3);
    expect(inputCurrent).toBeGreaterThan(1.1e-3);
    expect(inputCurrent).toBeLessThan(1.5e-3);
    recordAccuracy(SUITE, 'ULN2003A yük akımı (100 Ω, 12 V)', (12 - saturation) / 100, solution.i('U1', 'out1'), {
      relative: 1e-6,
      unit: 'A',
      source: '(V_s − V_CE(sat))/R_yük (ölçülen doyma gerilimiyle KCL tutarlılığı)',
    });
    expect(codes(solution.diagnostics)).not.toContain('ELEC_OVERCURRENT');
  });

  it('kesimde: çıkış besleme geriliminde, kaçak akım ihmal edilebilir', () => {
    const solution = solveDc(driver(0, 100));
    expect(solution.v('out')).toBeGreaterThan(11.999);
    expect(Math.abs(solution.i('U1', 'out1'))).toBeLessThan(1e-6);
  });

  it('kanal akımı 500 mA sınırını aşarsa uyarı verilir', () => {
    const solution = solveDc(driver(5, 10));
    const warnings = solution.diagnostics.list().filter((entry) => entry.code === 'ELEC_OVERCURRENT');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('500 mA');
  });

  it('endüktif yük kesilirken serbest geçiş diyodu çıkışı besleme + diyot düşümünde tutar', () => {
    const project = new ProjectBuilder('uln-inductive')
      .add('VIN', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 0, riseTime: 1e-6, fallTime: 1e-6, width: 5e-3, period: 1 })
      .add('VL', 'dc-voltage-source', { voltage: 12 })
      .add('U1', 'uln2003a')
      .add('K1', 'relay', { coilResistance: 120, coilInductance: 0.1, pickupVoltage: 9, dropoutVoltage: 1 })
      .connect('in', ['VIN.pos', 'U1.in1'])
      .connect('supply', ['VL.pos', 'K1.coil1', 'U1.com'])
      .connect('out', ['K1.coil2', 'U1.out1'])
      .ground(['VIN.neg', 'VL.neg', 'U1.gnd'])
      .build();
    const solution = solveTransient(project, { stopTime: 10e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    let peak = 0;
    for (const value of solution.wave('out')) peak = Math.max(peak, value);
    expect(peak).toBeGreaterThan(12.3);
    expect(peak).toBeLessThan(13.3);
  });
});
