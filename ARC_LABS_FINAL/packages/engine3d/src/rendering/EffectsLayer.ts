import {
  Color,
  ConeGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Object3D,
} from 'three';

/**
 * What a running circuit does to the bench besides lighting it: arrows that move along the wires with
 * the current, parts coloured by their temperature, and parts that were destroyed - charred, with smoke.
 *
 * The host says which wire carries what, how warm a part is and which part is gone; this layer only draws it.
 */
export interface BenchEffects {
  /** Amperes by wire id, positive from the start to the end of the wire. */
  wireCurrents?: ReadonlyMap<string, number>;
  /** Degrees Celsius by component id. */
  temperatures?: ReadonlyMap<string, number>;
  /** Destroyed components. */
  burnt?: ReadonlySet<string>;
  /** False while the circuit stands still: the arrows stay where they are. */
  moving?: boolean;
}

export interface EffectsSource {
  /** Points of the middle line of a wire (x, y, z …) in millimetres. */
  polyline(wireId: string): { points: Float32Array; count: number } | null;
  /** Where smoke leaves a component: the middle of its top, and its size. */
  vent(componentId: string): { position: Vector3; size: number } | null;
}

/** Distance between two arrows (mm) and their speed at 1 mA (mm/s); a tenfold current is clearly faster, never a blur. */
const SPACING = 9;
const BASE_SPEED = 11;
const MAX_ARROWS = 3000;
const SMALLEST_CURRENT = 1e-6;

export const flowSpeed = (current: number): number => Math.sign(current) * BASE_SPEED * Math.min(4, Math.max(0.25, 1 + Math.log10(Math.max(Math.abs(current), 1e-9) / 1e-3) * 0.6));

/** Smoke of one component: puffs that rise, grow and fade; after this time the part only stays black. */
const PUFFS = 16;
const PUFF_LIFE_S = 2.4;
const SMOKE_S = 14;
const FLASH_S = 0.35;
const MAX_SMOKING = 24;

const CHARRED = new Color(0.1, 0.095, 0.09);
const HEAT_STOPS: readonly [number, Color][] = [
  [30, new Color(1, 1, 1)],
  [45, new Color(1, 0.94, 0.62)],
  [70, new Color(1, 0.66, 0.24)],
  [110, new Color(1, 0.3, 0.14)],
  [160, new Color(0.95, 0.08, 0.12)],
];

/** Colour a part is multiplied with at a temperature: unchanged when cool, over yellow and orange to red. */
export function heatTint(temperature: number, target: Color = new Color()): Color {
  let previous = HEAT_STOPS[0] as (typeof HEAT_STOPS)[number];
  if (temperature <= previous[0]) return target.copy(previous[1]);
  for (const stop of HEAT_STOPS) {
    if (temperature <= stop[0]) {
      const share = (temperature - previous[0]) / Math.max(1e-6, stop[0] - previous[0]);
      return target.copy(previous[1]).lerp(stop[1], share);
    }
    previous = stop;
  }
  return target.copy(previous[1]);
}

const FORWARD = new Vector3(0, 1, 0);

export class EffectsLayer {
  private readonly arrows: InstancedMesh;
  private readonly smoke: InstancedMesh;
  private readonly flash: InstancedMesh;
  private effects: BenchEffects = {};
  /** When a component was first reported as destroyed (ms of the frame clock). */
  private readonly burntSince = new Map<string, number>();
  private phase = new Map<string, number>();
  private lastFrame = 0;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly direction = new Vector3();
  private readonly turn = new Quaternion();
  private readonly scale = new Vector3();
  private readonly tints = new Map<string, Color>();

  constructor(
    private readonly parent: Object3D,
    private readonly source: EffectsSource,
  ) {
    this.arrows = new InstancedMesh(new ConeGeometry(1.75, 4, 12), new MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false, fog: false }), MAX_ARROWS);
    this.smoke = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial({ color: '#8d8b88', transparent: true, opacity: 0.16, depthWrite: false, fog: false }), PUFFS * MAX_SMOKING);
    this.flash = new InstancedMesh(new SphereGeometry(1, 12, 10), new MeshBasicMaterial({ color: '#ffb04a', transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, fog: false }), MAX_SMOKING);
    for (const mesh of [this.arrows, this.smoke, this.flash]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.parent.add(mesh);
    }
    this.smoke.renderOrder = 6;
  }

  set(effects: BenchEffects | null): void {
    this.effects = effects ?? {};
    const burnt = this.effects.burnt ?? new Set<string>();
    for (const id of this.burntSince.keys()) if (!burnt.has(id)) this.burntSince.delete(id);
    this.tints.clear();
    for (const [id, temperature] of this.effects.temperatures ?? []) {
      if (temperature > (HEAT_STOPS[0]?.[0] ?? 0)) this.tints.set(id, heatTint(temperature));
    }
    for (const id of burnt) this.tints.set(id, CHARRED);
    if (!this.effects.wireCurrents) this.phase.clear();
  }

  /** Colours of the components that differ from their own, by component id. */
  get componentTints(): ReadonlyMap<string, Color> {
    return this.tints;
  }

  /** Numbers for diagnostics and tests. */
  getStats(): { arrows: number; puffs: number; tinted: number } {
    return { arrows: this.arrows.count, puffs: this.smoke.count, tinted: this.tints.size };
  }

  /** Draws the state at a time. Returns true while something moves, so that another frame is wanted. */
  update(timeMs: number): boolean {
    const elapsed = Math.min(0.1, Math.max(0, (timeMs - this.lastFrame) / 1000));
    this.lastFrame = timeMs;
    const flowing = this.updateArrows(elapsed);
    const smoking = this.updateSmoke(timeMs);
    return flowing || smoking;
  }

  private updateArrows(elapsed: number): boolean {
    let count = 0;
    let moving = false;
    for (const [wireId, current] of this.effects.wireCurrents ?? []) {
      if (Math.abs(current) < SMALLEST_CURRENT || count >= MAX_ARROWS) continue;
      const line = this.source.polyline(wireId);
      if (!line || line.count < 2) continue;
      const speed = this.effects.moving === false ? 0 : flowSpeed(current);
      const phase = (((this.phase.get(wireId) ?? 0) + speed * elapsed) % SPACING + SPACING) % SPACING;
      this.phase.set(wireId, phase);
      if (speed !== 0) moving = true;
      count = this.placeAlong(line, phase, current < 0 ? -1 : 1, Math.min(1.5, 0.8 + Math.log10(1 + Math.abs(current) * 1000) * 0.22), count);
    }
    this.arrows.count = count;
    this.arrows.visible = count > 0;
    if (count > 0) this.arrows.instanceMatrix.needsUpdate = true;
    return moving;
  }

  private placeAlong(line: { points: Float32Array; count: number }, phase: number, sign: number, size: number, first: number): number {
    let index = first;
    let next = phase;
    let travelled = 0;
    const { points } = line;
    for (let at = 1; at < line.count && index < MAX_ARROWS; at += 1) {
      const from = (at - 1) * 3;
      const to = at * 3;
      const dx = (points[to] ?? 0) - (points[from] ?? 0);
      const dy = (points[to + 1] ?? 0) - (points[from + 1] ?? 0);
      const dz = (points[to + 2] ?? 0) - (points[from + 2] ?? 0);
      const length = Math.hypot(dx, dy, dz);
      if (length <= 1e-6) continue;
      while (next <= travelled + length && index < MAX_ARROWS) {
        const share = (next - travelled) / length;
        this.position.set((points[from] ?? 0) + dx * share, (points[from + 1] ?? 0) + dy * share, (points[from + 2] ?? 0) + dz * share);
        this.direction.set((dx / length) * sign, (dy / length) * sign, (dz / length) * sign);
        this.turn.setFromUnitVectors(FORWARD, this.direction);
        this.scale.setScalar(size);
        this.arrows.setMatrixAt(index, this.matrix.compose(this.position, this.turn, this.scale));
        index += 1;
        next += SPACING;
      }
      travelled += length;
    }
    return index;
  }

  private updateSmoke(timeMs: number): boolean {
    let puffs = 0;
    let flashes = 0;
    let moving = false;
    this.turn.identity();
    for (const id of this.effects.burnt ?? []) {
      if (!this.burntSince.has(id)) this.burntSince.set(id, timeMs);
      const age = (timeMs - (this.burntSince.get(id) ?? timeMs)) / 1000;
      if (age > SMOKE_S || flashes >= MAX_SMOKING) continue;
      const vent = this.source.vent(id);
      if (!vent) continue;
      moving = true;
      const size = Math.min(14, Math.max(2.2, vent.size));
      if (age < FLASH_S) {
        this.scale.setScalar(size * (0.5 + (age / FLASH_S) * 1.3));
        this.flash.setMatrixAt(flashes, this.matrix.compose(vent.position, this.turn, this.scale));
        flashes += 1;
      }
      // The column thins out over its last seconds.
      const strength = Math.min(1, (SMOKE_S - age) / 4);
      for (let puff = 0; puff < PUFFS && puffs < PUFFS * MAX_SMOKING; puff += 1) {
        const born = (puff / PUFFS) * PUFF_LIFE_S;
        if (age < born) continue;
        const life = ((age - born) % PUFF_LIFE_S) / PUFF_LIFE_S;
        const swirl = puff * 2.4 + life * 3;
        this.position.set(
          vent.position.x + Math.sin(swirl) * size * 0.35 * life * 2,
          vent.position.y + life * size * 5.5,
          vent.position.z + Math.cos(swirl * 1.3) * size * 0.35 * life * 2,
        );
        // Grows while it rises and shrinks away at the end: the material has one opacity for all puffs.
        this.scale.setScalar(size * (0.25 + life * 1.1) * Math.min(1, (1 - life) * 3) * strength);
        this.smoke.setMatrixAt(puffs, this.matrix.compose(this.position, this.turn, this.scale));
        puffs += 1;
      }
    }
    this.smoke.count = puffs;
    this.smoke.visible = puffs > 0;
    this.flash.count = flashes;
    this.flash.visible = flashes > 0;
    if (puffs > 0) this.smoke.instanceMatrix.needsUpdate = true;
    if (flashes > 0) this.flash.instanceMatrix.needsUpdate = true;
    return moving;
  }

  dispose(): void {
    for (const mesh of [this.arrows, this.smoke, this.flash]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
  }
}
