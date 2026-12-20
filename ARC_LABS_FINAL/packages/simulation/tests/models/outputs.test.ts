/**
 * Çıkış bileşenleri: DC motor, buzzer, röle, yedi parçalı gösterge ve ULN2003A.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine } from '../../src/index.ts';
import type { ParameterMap, Project, SimulationRequest, SimulationResult } from '../../src/index.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';
import { bisect } from '../helpers/reference.ts';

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

  describe('sabit yük ve sürtünme torku', () => {
    const loaded = (parameters: ParameterMap, voltage = V) =>
      new ProjectBuilder('motor-load')
        .add('V1', 'dc-voltage-source', { voltage })
        .add('M1', 'dc-motor', parameters)
        .connect('a', ['V1.pos', 'M1.pos'])
        .ground(['V1.neg', 'M1.neg'])
        .build();
    /** Kararlı durum: k·(V − k·ω)/R = b·ω + T·tanh(ω). */
    const steadySpeed = (torque: number, voltage = V): number => bisect((speed) => (K * (voltage - K * speed)) / R - B * speed - torque * Math.tanh(speed), 0, voltage / K);
    const direct = (solution: ReturnType<typeof solveDc>): void => {
      expect(solution.output.ok).toBe(true);
      expect(solution.output.convergence.method).toBe('newton');
      expect(codes(solution.diagnostics)).not.toContain('NUM_CONVERGENCE_AID');
    };

    it('yük altında: hız düşer, akım yük torkuyla artar', () => {
      const torque = 2e-3;
      const solution = solveDc(loaded({ loadTorque: torque }));
      direct(solution);
      // tanh(ω) = 1: ω = (k·V/R − T)/(b + k²/R), i = (b·ω + T)/k
      const speed = ((K * V) / R - torque) / (B + (K * K) / R);
      const component = solution.output.snapshot?.components.M1;
      recordAccuracy(SUITE, 'DC motor yük altında hız (T = 2 mN·m)', speed, component?.quantities.speed ?? Number.NaN, { relative: 1e-9, unit: 'rad/s', source: 'ω = (k·V/R − T)/(b + k²/R)' });
      recordAccuracy(SUITE, 'DC motor yük altında akım (T = 2 mN·m)', (B * speed + torque) / K, solution.i('M1', 'pos'), { relative: 1e-9, unit: 'A', source: 'i = (b·ω + T)/k' });
      expect(component?.state).toMatchObject({ running: true, stalled: false });
      // Yüksüz motora göre: hız düşük, akım yüksek.
      expect(speed).toBeLessThan(speedSteady);
      expect(solution.i('M1', 'pos')).toBeGreaterThan((B * speedSteady) / K);
    });

    it('sürtünme torku yük torkuyla toplanır; boşta akımı I₀ = T_s/k belirler', () => {
      const together = solveDc(loaded({ loadTorque: 1.5e-3, frictionTorque: 5e-4 }));
      const single = solveDc(loaded({ loadTorque: 2e-3 }));
      direct(together);
      expect(together.i('M1', 'pos')).toBeCloseTo(single.i('M1', 'pos'), 12);
      // Viskoz sürtünmesiz, yalnız sabit sürtünmeli motor: boşta akımı gerilimden bağımsızdır.
      for (const voltage of [3, 6, -6]) {
        const solution = solveDc(loaded({ frictionTorque: 5e-4, viscousFriction: 0 }, voltage));
        direct(solution);
        const sign = Math.sign(voltage);
        recordAccuracy(SUITE, `DC motor boşta akımı (yalnız sabit sürtünme, ${voltage} V)`, (sign * 5e-4) / K, solution.i('M1', 'pos'), { relative: 1e-9, unit: 'A', source: 'I₀ = T_s/k_t' });
        recordAccuracy(SUITE, `DC motor boşta hızı (yalnız sabit sürtünme, ${voltage} V)`, (voltage - (sign * R * 5e-4) / K) / K, solution.output.snapshot?.components.M1?.quantities.speed ?? Number.NaN, {
          relative: 1e-9,
          unit: 'rad/s',
          source: 'ω = (V − I₀·R)/k_e',
        });
      }
    });

    it('kilitli rotor: yük torku motor torkundan büyükse mil dönmez, akım V/R düzeyindedir', () => {
      for (const voltage of [6, -6, 1]) {
        const torque = 0.01; // k·|V|/R = 6,6 mN·m < 10 mN·m
        const solution = solveDc(loaded({ loadTorque: torque }, voltage));
        direct(solution);
        const magnitude = steadySpeed(torque, Math.abs(voltage));
        expect(magnitude).toBeLessThan(1); // yumuşatma bölgesinin içinde "sürünme"
        const component = solution.output.snapshot?.components.M1;
        recordAccuracy(SUITE, `DC motor kilitli rotor akımı (${voltage} V)`, (voltage - Math.sign(voltage) * K * magnitude) / R, solution.i('M1', 'pos'), {
          relative: 1e-9,
          unit: 'A',
          source: 'k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme); i = (V − k·ω)/R ≈ V/R',
        });
        expect(component?.state).toMatchObject({ running: false, stalled: true });
        expect(component?.visual).toMatchObject({ motorSpeed: 0, motorDirection: 0 });
      }
      // Gerilim yokken mil durur ama "kilitli" sayılmaz.
      expect(solveDc(loaded({ loadTorque: 0.01 }, 0)).output.snapshot?.components.M1?.state).toMatchObject({ running: false, stalled: false });
    });

    it('azalan gerilim taraması: çalışan motor yük torkunun altına düşünce kilitlenir (her noktada çözüm)', async () => {
      // Önceki nokta düz (doymuş) bölgededir; hız adımı sınırlanmadığında kilitlenme noktasında Newton ileri/geri
      // dönüş arasında gidip gelir ve nokta ancak yakınsama yardımıyla (gmin adımlama) çözülür.
      const torque = 3e-3; // kilitlenme: k·V/R < T  →  V < 2,727 V
      const result = await runEngine(
        loaded({ loadTorque: torque }),
        { type: 'dc-sweep', sourceComponentId: 'V1', start: 6, stop: 0.5, points: 12 },
        { probes: [{ kind: 'component-current', componentId: 'M1', id: 'i' }] },
      );
      expect(result.status).toBe('completed');
      const reported = result.diagnostics.map((entry) => entry.code);
      expect(reported).not.toContain('NUM_NO_CONVERGENCE');
      expect(reported).not.toContain('NUM_CONVERGENCE_AID');
      const voltages = Array.from(result.sweep?.values ?? []);
      const currents = Array.from(result.sweep?.signals.find((signal) => signal.id === 'i')?.values ?? []);
      expect(voltages).toHaveLength(12);
      voltages.forEach((voltage, index) => {
        const speed = steadySpeed(torque, voltage);
        recordAccuracy(SUITE, `DC motor yük altında gerilim taraması: akım (${voltage.toFixed(1)} V)`, (voltage - K * speed) / R, currents[index] as number, {
          relative: 1e-6,
          unit: 'A',
          source: 'k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme)',
        });
      });
    });

    it('kalkış: sabit sürtünmeli motorun hızlanması bağımsız sayısal çözümle (RK4) uyumludur', () => {
      const friction = 1e-3;
      const solution = solveTransient(
        loaded({ frictionTorque: friction }),
        { stopTime: 1.2, startMode: 'initial-conditions' },
        { probes: [{ kind: 'component-current', componentId: 'M1', id: 'i' }] },
      );
      expect(solution.output.ok).toBe(true);
      // L·i' = V − R·i − k·ω,  J·ω' = k·i − b·ω − T·tanh(ω)   (dördüncü derece Runge–Kutta, 2 µs adım)
      const derivative = (i: number, w: number): [number, number] => [(V - R * i - K * w) / L, (K * i - B * w - friction * Math.tanh(w)) / J];
      const reference = (until: number): { current: number; speed: number } => {
        const dt = 2e-6;
        let i = 0;
        let w = 0;
        for (let step = 0; step < Math.round(until / dt); step++) {
          const [a1, b1] = derivative(i, w);
          const [a2, b2] = derivative(i + (dt / 2) * a1, w + (dt / 2) * b1);
          const [a3, b3] = derivative(i + (dt / 2) * a2, w + (dt / 2) * b2);
          const [a4, b4] = derivative(i + dt * a3, w + dt * b3);
          i += (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
          w += (dt / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
        }
        return { current: i, speed: w };
      };
      for (const t of [0.05, 0.3, 1.0]) {
        recordAccuracy(SUITE, `DC motor (sabit sürtünmeli) kalkış akımı i(${t} s)`, reference(t).current, solution.at('i', t), { relative: 3e-3, unit: 'A', source: 'Runge–Kutta 4 (bağımsız sayısal çözüm)' });
      }
      recordAccuracy(SUITE, 'DC motor (sabit sürtünmeli) hızı ω(1,2 s)', reference(1.2).speed, solution.output.snapshot?.components.M1?.quantities.speed ?? Number.NaN, {
        relative: 3e-3,
        unit: 'rad/s',
        source: 'Runge–Kutta 4 (bağımsız sayısal çözüm)',
      });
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

  it('kontağın konum değiştirdiği anın kaydında sahte akım sıçraması yoktur', () => {
    // Kapanan kontak, kapandığı an hâlâ açıkkenki gerilimi (12 V) taşıyan çözümle değerlendirilirse kayıtta
    // 12 V / 50 mΩ = 240 A'lik gerçek olmayan bir örnek oluşur. Kayıt eski konumla yapılır.
    const project = relayCircuit(0);
    Object.assign(project.components.find((component) => component.id === 'VC')?.parameters as ParameterMap, {
      waveform: 'pulse',
      low: 0,
      high: 5,
      delay: 1e-3,
      riseTime: 1e-6,
      fallTime: 1e-6,
      width: 4e-3,
      period: 1,
    });
    const solution = solveTransient(project, { stopTime: 0.012 }, { probes: [{ kind: 'component-current', componentId: 'K1', pinId: 'com', id: 'contact' }] });
    expect(solution.output.ok).toBe(true);
    const largest = Math.max(...Array.from(solution.wave('contact'), Math.abs));
    recordAccuracy(SUITE, 'Röle kontak akımının en büyük kayıtlı değeri (çekme ve bırakma anları dahil)', 12 / 120.05, largest, {
      relative: 1e-6,
      unit: 'A',
      source: '12 V/(120 Ω + 50 mΩ kontak)',
    });
    // Darbe bittikten sonra bobin akımı söner ve kontak yeniden açılır.
    expect(Math.abs(solution.at('contact', 0.0115))).toBeLessThan(1e-7);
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

describe('eleman başına akım sınırı: ortak uçtaki toplam akım sınırla karşılaştırılmaz', () => {
  /** Ortak katotlu gösterge: `lit` parçaları `resistance` üzerinden 5 V'a bağlı; parça sınırı 25 mA. */
  function display(lit: string[], resistance: number) {
    const builder = new ProjectBuilder('seven-rated').add('V1', 'dc-voltage-source', { voltage: 5 }).add('DS1', 'seven-segment', { maxCurrent: 0.025 });
    const supply = ['V1.pos'];
    for (const segment of lit) {
      builder.add(`R${segment}`, 'resistor', { resistance }).connect(`n${segment}`, [`R${segment}.b`, `DS1.${segment}`]);
      supply.push(`R${segment}.a`);
    }
    return builder.connect('vcc', supply).ground(['V1.neg', 'DS1.com']).build();
  }

  it('yedi parçalı gösterge: sekiz parça 20 mA ile yanarken (ortak uçta 160 mA) uyarı verilmez', () => {
    const solution = solveDc(display(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'], 150));
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.i('DS1', 'com'))).toBeCloseTo(0.16, 6);
    expect(codes(solution.diagnostics)).not.toContain('ELEC_OVERCURRENT');
  });

  it('yedi parçalı gösterge: tek bir parça sınırı aşarsa uyarı verilir', () => {
    // 5 V, 82 Ω: parça akımı ≈ 34 mA > 25 mA.
    const solution = solveDc(display(['a'], 82));
    const warnings = solution.diagnostics.list().filter((entry) => entry.code === 'ELEC_OVERCURRENT');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('25 mA');
  });

  /** Ortak katotlu RGB LED: üç kanal ayrı dirençlerle 9 V'a bağlı; kanal sınırı 20 mA. */
  function rgb(red: number, green: number, blue: number) {
    return new ProjectBuilder('rgb-rated')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('D1', 'rgb-led', { maxCurrent: 0.02 })
      .add('RR', 'resistor', { resistance: red })
      .add('RG', 'resistor', { resistance: green })
      .add('RB', 'resistor', { resistance: blue })
      .connect('vcc', ['V1.pos', 'RR.a', 'RG.a', 'RB.a'])
      .connect('r', ['RR.b', 'D1.red'])
      .connect('g', ['RG.b', 'D1.green'])
      .connect('b', ['RB.b', 'D1.blue'])
      .ground(['V1.neg', 'D1.common'])
      .build();
  }

  it('RGB LED: üç kanal yaklaşık 10 mA ile yanarken (ortak uçta ≈ 31 mA) uyarı verilmez', () => {
    const solution = solveDc(rgb(680, 560, 560));
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.i('D1', 'common'))).toBeGreaterThan(0.03);
    for (const channel of ['red', 'green', 'blue']) expect(Math.abs(solution.i('D1', channel))).toBeLessThan(0.012);
    expect(codes(solution.diagnostics)).not.toContain('ELEC_OVERCURRENT');
  });

  it('RGB LED: bir kanal sınırı aşarsa uyarı verilir', () => {
    // Kırmızı kanal: (9 V − 2 V) / 220 Ω ≈ 31 mA > 20 mA.
    const solution = solveDc(rgb(220, 560, 560));
    expect(codes(solution.diagnostics)).toContain('ELEC_OVERCURRENT');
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
