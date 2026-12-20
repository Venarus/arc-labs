import { Color, DynamicDrawUsage, InstancedMesh, Matrix4 } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';

/**
 * GPU instancing of one asset part (geometry + material) for all component instances that
 * use it. A pool is a single draw call regardless of how many instances it contains.
 */

/** Stable reference to one instance slot. The slot index may change when the pool compacts. */
export interface SlotHandle {
  slot: number;
}

const WHITE = new Color(1, 1, 1);
const scratchMatrix = new Matrix4();
const INITIAL_CAPACITY = 16;

export class InstancedPartPool {
  mesh: InstancedMesh;
  private capacity: number;
  private readonly handles: SlotHandle[] = [];
  private matricesDirty = false;
  private colorsDirty = false;

  constructor(
    private readonly parent: Object3D,
    private readonly geometry: BufferGeometry,
    private readonly material: Material,
    /** Transform from part space to component-local millimetres. */
    private readonly partMatrix: Matrix4,
    private readonly shadows: { cast: boolean; receive: boolean },
    capacity = INITIAL_CAPACITY,
  ) {
    this.capacity = capacity;
    this.mesh = this.createMesh(capacity);
    this.parent.add(this.mesh);
  }

  private createMesh(capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = this.shadows.cast;
    mesh.receiveShadow = this.shadows.receive;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = true;
    // Allocate per-instance colours up front so that tinting never switches shader variants.
    mesh.setColorAt(0, WHITE);
    const colors = mesh.instanceColor;
    if (colors) {
      colors.setUsage(DynamicDrawUsage);
      (colors.array as Float32Array).fill(1);
    }
    return mesh;
  }

  get count(): number {
    return this.handles.length;
  }

  allocate(): SlotHandle {
    if (this.handles.length === this.capacity) {
      this.grow();
    }
    const handle: SlotHandle = { slot: this.handles.length };
    this.handles.push(handle);
    this.mesh.count = this.handles.length;
    this.mesh.setColorAt(handle.slot, WHITE);
    this.colorsDirty = true;
    this.matricesDirty = true;
    return handle;
  }

  /** Frees a slot. The last instance is moved into the gap to keep the pool dense. */
  release(handle: SlotHandle): void {
    const slot = handle.slot;
    const lastIndex = this.handles.length - 1;
    if (slot < 0 || slot > lastIndex || this.handles[slot] !== handle) {
      return;
    }
    if (slot !== lastIndex) {
      const moved = this.handles[lastIndex] as SlotHandle;
      const matrices = this.mesh.instanceMatrix.array;
      matrices.copyWithin(slot * 16, lastIndex * 16, lastIndex * 16 + 16);
      const colors = this.mesh.instanceColor?.array;
      if (colors) {
        colors.copyWithin(slot * 3, lastIndex * 3, lastIndex * 3 + 3);
      }
      moved.slot = slot;
      this.handles[slot] = moved;
    }
    this.handles.pop();
    handle.slot = -1;
    this.mesh.count = this.handles.length;
    this.matricesDirty = true;
    this.colorsDirty = true;
  }

  /** Sets the world matrix of the component instance that owns the slot. */
  setInstanceMatrix(handle: SlotHandle, instanceMatrix: Matrix4): void {
    if (handle.slot < 0) {
      return;
    }
    scratchMatrix.multiplyMatrices(instanceMatrix, this.partMatrix);
    this.mesh.setMatrixAt(handle.slot, scratchMatrix);
    this.matricesDirty = true;
  }

  setTint(handle: SlotHandle, color: Color): void {
    if (handle.slot < 0) {
      return;
    }
    this.mesh.setColorAt(handle.slot, color);
    this.colorsDirty = true;
  }

  setShadows(cast: boolean, receive: boolean): void {
    this.shadows.cast = cast;
    this.shadows.receive = receive;
    this.mesh.castShadow = cast;
    this.mesh.receiveShadow = receive;
  }

  /** Uploads pending changes. Called once per rendered frame. Returns true when anything changed. */
  flush(): boolean {
    let changed = false;
    if (this.matricesDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.computeBoundingSphere();
      this.matricesDirty = false;
      changed = true;
    }
    if (this.colorsDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this.colorsDirty = false;
      changed = true;
    }
    return changed;
  }

  private grow(): void {
    const previous = this.mesh;
    const nextCapacity = this.capacity * 2;
    const next = this.createMesh(nextCapacity);
    next.instanceMatrix.array.set(previous.instanceMatrix.array);
    if (previous.instanceColor && next.instanceColor) {
      next.instanceColor.array.set(previous.instanceColor.array);
    }
    next.count = previous.count;
    this.parent.remove(previous);
    previous.dispose();
    this.parent.add(next);
    this.mesh = next;
    this.capacity = nextCapacity;
    this.matricesDirty = true;
    this.colorsDirty = true;
  }

  /** Removes the pool from the scene. Geometry and material are owned by the asset manager. */
  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.handles.length = 0;
  }
}

/** Owns all instancing pools of the scene, keyed by asset part. */
export class InstancingManager {
  private readonly pools = new Map<string, InstancedPartPool>();
  private shadows = { cast: true, receive: true };

  constructor(private readonly parent: Object3D) {}

  getPool(key: string, geometry: BufferGeometry, material: Material, partMatrix: Matrix4): InstancedPartPool {
    let pool = this.pools.get(key);
    if (!pool) {
      pool = new InstancedPartPool(this.parent, geometry, material, partMatrix, { ...this.shadows });
      this.pools.set(key, pool);
    }
    return pool;
  }

  setShadows(cast: boolean, receive: boolean): void {
    this.shadows = { cast, receive };
    for (const pool of this.pools.values()) {
      pool.setShadows(cast, receive);
    }
  }

  /** Uploads pending changes of all pools. Returns true when anything changed. */
  flush(): boolean {
    let changed = false;
    for (const pool of this.pools.values()) {
      changed = pool.flush() || changed;
    }
    return changed;
  }

  /** Drops pools that no longer contain any instance. */
  pruneEmpty(): void {
    for (const [key, pool] of this.pools) {
      if (pool.count === 0) {
        pool.dispose();
        this.pools.delete(key);
      }
    }
  }

  /** Drops every pool whose key starts with the prefix (used when an asset is released). */
  disposeByPrefix(prefix: string): void {
    for (const [key, pool] of this.pools) {
      if (key.startsWith(prefix)) {
        pool.dispose();
        this.pools.delete(key);
      }
    }
  }

  get poolCount(): number {
    return this.pools.size;
  }

  get instanceCount(): number {
    let total = 0;
    for (const pool of this.pools.values()) {
      total += pool.count;
    }
    return total;
  }

  dispose(): void {
    for (const pool of this.pools.values()) {
      pool.dispose();
    }
    this.pools.clear();
  }
}
