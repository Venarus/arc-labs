/**
 * Analog denklem sistemi: matris yapısı kurulumu ve Newton–Raphson çözümü.
 *
 * Yakınsama ölçütü üç koşulun birlikte sağlanmasıdır:
 *  1. Ardışık yinelemeler arası değişim: |Δx| <= reltol·max(|x|) + mutlak tolerans
 *  2. Hiçbir eleman bu yinelemede gerilim sınırlaması uygulamamış olmalı
 *  3. Çözümde yeniden değerlendirilen doğrusal olmayan artık küçük olmalı:
 *     |A(x)·x − b(x)|_i <= reltol·ölçek_i + mutlak tolerans
 * Böylece raporlanan çözüm, eleman denklemlerinin gerçek (doğrusallaştırılmamış)
 * KCL/KVL artığıyla doğrulanmış olur. Başarısızlık asla gizlenmez.
 */

import type { FactorStatus } from '../math/dense.ts';
import type { NumericalOptions } from '../shared/types.ts';
import { thermalVoltage } from '../shared/constants.ts';
import type { AnalogElement, Circuit, LoadContext, SetupContext } from './circuit.ts';
import { ComplexLinearSystem, MatrixStructure, RealLinearSystem, chooseBackend } from './matrix.ts';

export type NewtonFailure = 'none' | 'singular' | 'non-finite' | 'iteration-limit';

export interface NewtonOutcome {
  converged: boolean;
  iterations: number;
  failure: NewtonFailure;
  /** Son doğrulanan artığın en büyük mutlak değeri. */
  residualNorm: number;
  /** Son yinelemedeki en büyük göreli değişim. */
  maxDelta: number;
  /** Tekillikte: sorunlu bilinmeyen indeksi; yakınsamamada: en çok değişen bilinmeyen. */
  worstUnknown: number;
}

/** Büyük terimlerin farkında kalan göreli yuvarlama hatası (birkaç makine epsilonu). */
const ROUNDING = 1e-15;

export class AnalogSystem {
  readonly circuit: Circuit;
  readonly options: NumericalOptions;
  readonly structure: MatrixStructure;
  readonly real: RealLinearSystem;
  readonly n: number;
  readonly nodeUnknowns: number;
  readonly backend: 'dense' | 'sparse';
  /** Geçerli çözüm / yineleme ([n] = 0). Referansı sabittir. */
  readonly x: Float64Array;
  readonly ctx: LoadContext;
  readonly hasNonlinear: boolean;
  /** gmin adımlama için tüm düğüm köşegenlerine eklenen iletkenlik. */
  diagonalGmin = 0;
  /**
   * Boşta kalan düğümlerin bağı. Netlist kurulurken bulunamayan bir boşta düğüm (beslemesi bağlanmamış
   * bir tümdevrenin çıkışı gibi) matrisi tekil yaparsa bütün düğümler bu iletkenlikle toprağa bağlanır
   * ve bağ çözümlemenin sonuna kadar kalır. Gerekmedikçe 0'dır: sağlıklı devrelerin sonucu değişmez.
   */
  nodeShunt = 0;
  /** Bağ ilk gerektiğinde, tekilliği yaratan bilinmeyenle çağrılır. */
  onLooseNode: ((unknown: number) => void) | null = null;
  totalIterations = 0;

  private readonly xNew: Float64Array;
  private readonly diagonalHandles: Int32Array;
  /** Sahte geçici çözümde düğümlerin `diagonalGmin` ile bağlandığı değerler; aksi halde null. */
  private anchor: Float64Array | null = null;
  private complexSystem: ComplexLinearSystem | null = null;
  private readonly elements: AnalogElement[];

  constructor(circuit: Circuit, options: NumericalOptions) {
    circuit.finalize();
    this.circuit = circuit;
    this.options = options;
    const n = circuit.unknownCount;
    this.n = n;
    this.nodeUnknowns = circuit.nodeUnknowns;
    this.elements = circuit.elements;
    this.structure = new MatrixStructure(n);

    const branchByElement = new Map<string, number>();
    const branchByComponent = new Map<string, number>();
    for (const element of circuit.elements) {
      if (element.branchIndex >= 0) {
        branchByElement.set(element.id, element.branchIndex);
        if (!branchByComponent.has(element.componentId)) {
          branchByComponent.set(element.componentId, element.branchIndex);
        }
      }
    }
    const structure = this.structure;
    const setupContext: SetupContext = {
      n,
      eq: (node: number) => circuit.eq(node),
      entry: (row: number, col: number) => structure.entry(row, col),
      branchOfElement: (elementId: string) => branchByElement.get(elementId) ?? -1,
      branchOfComponent: (componentId: string) => branchByComponent.get(componentId) ?? -1,
    };
    for (const element of circuit.elements) element.setup(setupContext);

    this.diagonalHandles = new Int32Array(this.nodeUnknowns);
    for (let i = 0; i < this.nodeUnknowns; i++) this.diagonalHandles[i] = structure.entry(i, i);

    this.backend = chooseBackend(n, options.solver, options.denseThreshold);
    this.real = new RealLinearSystem(structure, {
      backend: this.backend,
      pivotAbsoluteTolerance: options.pivotAbsoluteTolerance,
      pivotRelativeTolerance: options.pivotRelativeTolerance,
    });
    this.x = new Float64Array(n + 1);
    this.xNew = new Float64Array(n + 1);
    this.hasNonlinear = circuit.elements.some((element) => element.nonlinear);
    this.ctx = {
      A: this.real.A,
      b: this.real.b,
      x: this.x,
      mode: 'dc',
      time: 0,
      dt: 0,
      ag: 0,
      theta: 0,
      gmin: options.gmin,
      sourceScale: 1,
      vt: thermalVoltage(options.temperatureC),
      temperatureC: options.temperatureC,
      iteration: 0,
      limited: false,
    };
  }

  /** AC analizi için aynı yapıyı paylaşan karmaşık sistem (ilk istekte kurulur). */
  complex(): ComplexLinearSystem {
    if (this.complexSystem === null) {
      this.complexSystem = new ComplexLinearSystem(this.structure, {
        backend: this.backend,
        pivotAbsoluteTolerance: this.options.pivotAbsoluteTolerance,
        pivotRelativeTolerance: this.options.pivotRelativeTolerance,
      });
    }
    return this.complexSystem;
  }

  /** Tüm elemanları geçerli `x` noktasında damgalar. */
  loadAll(): void {
    const ctx = this.ctx;
    const elements = this.elements;
    this.real.clear();
    ctx.limited = false;
    for (let i = 0; i < elements.length; i++) (elements[i] as AnalogElement).load(ctx);
    if (this.nodeShunt > 0) this.loadNodeShunt(this.real.A);
    if (this.diagonalGmin > 0) {
      const { A, b } = this.real;
      const { diagonalHandles: handles, anchor } = this;
      const g = this.diagonalGmin;
      for (let i = 0; i < handles.length; i++) {
        const handle = handles[i] as number;
        A[handle] = (A[handle] as number) + g;
        if (anchor !== null) b[i] = (b[i] as number) + g * (anchor[i] as number);
      }
    }
  }

  /** Boşta düğüm bağını verilen değer dizisinin (gerçek ya da karmaşık sistemin gerçel kısmı) köşegenine ekler. */
  loadNodeShunt(values: Float64Array): void {
    const handles = this.diagonalHandles;
    for (let i = 0; i < handles.length; i++) {
      const handle = handles[i] as number;
      values[handle] = (values[handle] as number) + this.nodeShunt;
    }
  }

  /**
   * Tekil kalan bir çözümü, bütün düğümleri toprağa zayıfça bağlayarak bir kez daha dener. İdeal kaynak
   * döngüleri dal bilinmeyenlerinde tekildir; bağ onları çözmez ve hata olduğu gibi kalır.
   */
  retryTied(values: Float64Array, failed: FactorStatus, solve: () => FactorStatus): FactorStatus {
    const conductance = this.options.floatingNodeConductance;
    if (this.nodeShunt > 0 || this.diagonalGmin > 0 || !(conductance > 0)) return failed;
    this.nodeShunt = conductance;
    this.loadNodeShunt(values);
    const status = solve();
    if (!status.ok) {
      this.nodeShunt = 0;
      return failed;
    }
    this.onLooseNode?.(failed.singularColumn);
    return status;
  }

  /**
   * Sahte geçici çözüm (pseudo-transient continuation): her düğüm kendi önceki değerine azalan bir
   * iletkenlikle bağlanır, böylece devre – kapasiteleri doluyormuş gibi – çözüme adım adım yürür.
   * Newton'un iki nokta arasında gidip geldiği devrelerde (S biçimli akım sınırları, eşikli kaynaklar)
   * son çaredir. Sonuç, bağlar tamamen kaldırılarak yapılan olağan bir Newton çözümüdür.
   */
  relax(maxIterations: number): NewtonOutcome {
    const { x } = this;
    const anchor = Float64Array.from(x);
    let conductance = 1;
    let growth = 2;
    this.anchor = anchor;
    for (let step = 0; step < 300 && conductance > 1e-12 && conductance < 1e7; step++) {
      this.diagonalGmin = conductance;
      if (this.newton(maxIterations).converged) {
        anchor.set(x);
        conductance /= growth;
        growth = Math.min(10, growth * 1.4);
      } else {
        x.set(anchor);
        for (const element of this.elements) element.reject?.();
        conductance *= 8;
        growth = 1.3;
      }
    }
    this.diagonalGmin = 0;
    this.anchor = null;
    return this.newton(maxIterations);
  }

  /**
   * Geçerli bağlam (mod, zaman, tümlev katsayıları) için Newton–Raphson çözümü.
   * Başlangıç tahmini `x` içindedir; başarıda `x` çözümü içerir ve elemanlar
   * tam olarak bu noktada değerlendirilmiş durumdadır.
   */
  newton(maxIterations: number): NewtonOutcome {
    const { real, ctx, x, xNew, n, nodeUnknowns, options } = this;
    const reltol = options.reltol;
    const vntol = options.vntol;
    const abstol = options.abstol;
    let deltaConverged = false;
    let maxDelta = Number.POSITIVE_INFINITY;
    let worstUnknown = -1;
    let residualNorm = Number.POSITIVE_INFINITY;

    for (let iteration = 0; iteration < maxIterations; iteration++) {
      ctx.iteration = iteration;
      this.loadAll();
      this.totalIterations++;

      if (iteration > 0 && !ctx.limited && (deltaConverged || !this.hasNonlinear)) {
        const residual = real.residual(x, abstol, vntol, nodeUnknowns);
        residualNorm = residual.maxAbs;
        if (residual.maxScaled <= reltol) {
          return {
            converged: true,
            iterations: iteration + 1,
            failure: 'none',
            residualNorm,
            maxDelta: Number.isFinite(maxDelta) ? maxDelta : 0,
            worstUnknown: -1,
          };
        }
        worstUnknown = residual.worstRow;
      }

      let status = real.solve(xNew);
      if (!status.ok) status = this.retryTied(real.A, status, () => real.solve(xNew));
      if (!status.ok) {
        return {
          converged: false,
          iterations: iteration + 1,
          failure: 'singular',
          residualNorm,
          maxDelta,
          worstUnknown: status.singularColumn,
        };
      }

      // Sonluluk ve değişim denetimi
      deltaConverged = true;
      maxDelta = 0;
      // Çok kısa adımda sığaçların eşlik kaynakları milyonlarca amperlik terimlerdir; dal akımları onların
      // farkından çıkar ve bu yuvarlama hatasından daha kesin olamaz.
      const currentTolerance = abstol + ROUNDING * real.largestScale;
      for (let i = 0; i < n; i++) {
        const next = xNew[i] as number;
        if (!Number.isFinite(next)) {
          return {
            converged: false,
            iterations: iteration + 1,
            failure: 'non-finite',
            residualNorm,
            maxDelta: Number.POSITIVE_INFINITY,
            worstUnknown: i,
          };
        }
        const previous = x[i] as number;
        const delta = Math.abs(next - previous);
        const magnitude = Math.max(Math.abs(next), Math.abs(previous));
        const absolute = i < nodeUnknowns ? vntol : currentTolerance;
        const tolerance = reltol * magnitude + absolute;
        const relative = delta / (magnitude + absolute / reltol);
        if (relative > maxDelta) {
          maxDelta = relative;
          if (delta > tolerance) worstUnknown = i;
        }
        if (delta > tolerance) deltaConverged = false;
      }
      x.set(xNew);
      x[n] = 0;
    }
    return {
      converged: false,
      iterations: maxIterations,
      failure: 'iteration-limit',
      residualNorm,
      maxDelta,
      worstUnknown,
    };
  }

  /** Bilinmeyen indeksi için okunabilir ad (tanılama iletileri için). */
  describeUnknown(index: number): string {
    if (index < 0) return '?';
    if (index < this.nodeUnknowns) return `V(${this.nodeLabel(index) ?? index})`;
    return `I(${this.circuit.branchLabels[index - this.nodeUnknowns] ?? index})`;
  }

  /** Düğümün kullanıcıya gösterilen adı: ağ adı ya da tek başına kalan bacak (`U1.vcc`). */
  nodeLabel(index: number): string | null {
    return this.circuit.nodeNames[index + 1]?.replace(/^node:/, '') ?? null;
  }

  /** Hiçbir ağa bağlı olmayan bir bacağın kendi düğümüyse (`node:<bileşen>.<bacak>`) o bacak. */
  pinOfUnknown(index: number): { componentId: string; pinId: string } | null {
    if (index < 0 || index >= this.nodeUnknowns) return null;
    const match = /^node:(.+)\.([^.]+)$/.exec(this.circuit.nodeNames[index + 1] ?? '');
    const [componentId, pinId] = [match?.[1], match?.[2]];
    if (componentId === undefined || pinId === undefined) return null;
    return this.elements.some((element) => element.componentId === componentId) ? { componentId, pinId } : null;
  }

  /** Bilinmeyenin ait olduğu bileşen: dal bilinmeyenleri, bileşenlerin iç düğümleri ve boştaki bacakları için. */
  componentOfUnknown(index: number): string | null {
    if (index < 0) return null;
    if (index < this.nodeUnknowns) {
      const pin = this.pinOfUnknown(index);
      if (pin !== null) return pin.componentId;
      const owner = /^(.+)#/.exec(this.circuit.nodeNames[index + 1] ?? '')?.[1];
      return owner !== undefined && this.elements.some((element) => element.componentId === owner) ? owner : null;
    }
    const label = this.circuit.branchLabels[index - this.nodeUnknowns];
    if (label === undefined) return null;
    const elementId = label.slice(0, label.lastIndexOf('#'));
    return this.circuit.getElement(elementId)?.componentId ?? null;
  }
}
