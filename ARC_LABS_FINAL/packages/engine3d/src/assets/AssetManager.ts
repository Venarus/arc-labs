import { Box3, LoadingManager, Matrix4, Vector3 } from 'three';
import type { BufferGeometry, InstancedMesh, Material, Mesh, Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ResolvedDefinition } from '../components/resolvedDefinition';
import { EngineError, hasErrors, isEngineError, issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { assetUnitToMillimeters } from '../shared/units';
import { MaterialLibrary, texturesOf } from './MaterialLibrary';
import { refineLibraryMaterial } from './materialRefinement';
import { describeUnsafePath, relativeDirectory, resolveAssetUrl } from './pathSafety';
import { pictureFrame, projectPicture } from './pictureProjection';
import { refineLibraryGeometry } from './shadingRefinement';

/**
 * GLB / glTF 2.0 asset pipeline.
 *
 * Responsibilities
 * - resolve relative asset paths safely and fetch the file,
 * - parse it with three.js' GLTFLoader (no network access for embedded data),
 * - convert metres to project millimetres through the part matrices,
 * - flatten the node hierarchy into draw-ready parts, grouped by level of detail,
 * - separate nodes that are driven by visual bindings,
 * - read explicit pin anchors (`extras.notreda_pin_id`, or the anchor node a pin names) and
 *   verify them against the definition,
 * - validate metadata, scale and bounds, and report clear errors,
 * - share materials, cache prepared assets and dispose GPU resources.
 *
 * Two asset conventions are understood (ASSET_FORMAT.md):
 * - engine assets: metadata in `extras.notreda` of the scene, pin anchors tagged with
 *   `extras.notreda_pin_id`;
 * - assets of the component library (@notreda/components): metadata on the root node
 *   (`nl_component_id`, `nl_schema_version`, `nl_length_unit`), pin anchors as named nodes
 *   (`CP__<pin>__<contact>`) that the pin definitions refer to with `anchorNode`, and breadboard
 *   tie points as GPU instances (`EXT_mesh_gpu_instancing`).
 *
 * Mesh names and visible geometry are never interpreted as electrical pins.
 */

export const SUPPORTED_ASSET_FORMAT_MAJOR = '1';
export const DEFAULT_MAX_ASSET_BYTES = 64 * 1024 * 1024;
/** Maximum distance in millimetres between a pin anchor node and the pin position of the definition. */
export const PIN_ANCHOR_TOLERANCE_MM = 0.05;

const UNSUPPORTED_REQUIRED_EXTENSIONS = new Set([
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_texture_basisu',
]);

export interface AssetPart {
  /** Name of the source node. */
  name: string;
  geometry: BufferGeometry;
  material: Material;
  /** Transform from the part's own space (asset units) to component-local millimetres. */
  matrix: Matrix4;
  triangles: number;
}

export interface AssetLodLevel {
  /** Level tag from the asset (0 = highest detail). */
  level: number;
  parts: AssetPart[];
  triangles: number;
}

export interface AssetDynamicNode {
  name: string;
  parts: AssetPart[];
  /** Bounds of the node at rest, in component-local millimetres. */
  bounds: Box3;
}

export interface AssetPinAnchor {
  nodeName: string;
  /** Position in component-local millimetres. */
  position: Vector3;
  /**
   * What kind of contact the model says this is ("battery-snap-9v", "binding-post-4mm"), where
   * the anchor node carries it. Only used to draw a fitting connector at a wire end.
   */
  connector?: string;
}

export interface PreparedAsset {
  definitionId: string;
  definitionVersion: string;
  uri: string;
  /** Levels of detail ordered from highest to lowest detail. Always at least one entry. */
  lods: AssetLodLevel[];
  /** Nodes driven by visual bindings, keyed by node name. */
  dynamicNodes: Map<string, AssetDynamicNode>;
  /** Explicit pin anchors found in the asset, keyed by pin ID. */
  pinAnchors: Map<string, AssetPinAnchor>;
  /** Kind of contact of a pin as the model names it, keyed by pin ID (see `AssetPinAnchor.connector`). */
  pinConnectors: Map<string, string>;
  /** Bounds of the highest level of detail including dynamic nodes, component-local millimetres. */
  bounds: Box3;
  /** `extras.notreda` of the glTF scene, or the metadata of a library asset's root node, if present. */
  metadata: Record<string, unknown> | null;
  warnings: ValidationIssue[];
  loadTimeMs: number;
  byteLength: number;
}

export type AssetValidationMode = 'strict' | 'lenient';

export interface AssetManagerOptions {
  /** Base location against which relative asset paths are resolved. */
  baseUrl?: string;
  /** Custom binary fetcher (tests, Electron IPC, bundled resources). Defaults to `fetch`. */
  fetchBinary?: (url: string, relativePath: string) => Promise<ArrayBuffer>;
  /**
   * "strict" (default): missing or mismatching NOTREDA metadata is an error.
   * "lenient": metadata problems are reported as warnings.
   */
  validation?: AssetValidationMode;
  maxFileBytes?: number;
  /** Largest texture edge in pixels kept in memory. Larger textures are downscaled when possible. */
  maxTextureSize?: number;
  /**
   * Adjusts the material of every part of a loaded model. Defaults to `refineLibraryMaterial`,
   * which gives the plain materials of the library models the look of what they stand for;
   * `null` draws every material exactly as the file describes it.
   */
  refineMaterial?: ((material: Material) => Material) | null;
  /**
   * Adjusts the geometry of every part of a loaded model in place, given the name of its
   * material. Defaults to `refineLibraryGeometry`, which joins the shading across the seams of
   * round surfaces (normals only, no vertex moves); `null` draws every model with the normals
   * of its file.
   */
  refineGeometry?: ((geometry: BufferGeometry, materialName: string) => void) | null;
}

export interface AssetStats {
  assets: number;
  geometries: number;
  materials: number;
  textures: number;
  bytes: number;
  totalLoadTimeMs: number;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Kind of contact an anchor node of a library model describes: `nl_connector` in the models of
 * the component library, `notreda_kind` in the models of the expansion packages.
 */
function connectorOfNode(node: Object3D): string | undefined {
  const extras = node.userData as Record<string, unknown>;
  const kind = extras.nl_connector ?? extras.notreda_kind;
  return typeof kind === 'string' && kind.length > 0 && kind.length <= 64 ? kind : undefined;
}

async function defaultFetchBinary(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new EngineError('ASSET_LOAD_FAILED', { uri: url, reason: `http-${response.status}` });
  }
  return response.arrayBuffer();
}

/** Extracts the JSON document of a GLB container or a .gltf file without loading any resource. */
export function readGltfJson(buffer: ArrayBuffer, format: 'glb' | 'gltf', uri: string): Record<string, unknown> {
  const fail = (reason: string): never => {
    throw new EngineError('ASSET_FORMAT_UNSUPPORTED', { uri, format, reason });
  };
  let text: string;
  if (format === 'glb') {
    if (buffer.byteLength < 20) {
      return fail('truncated');
    }
    const view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46546c67) {
      return fail('not-a-glb-file');
    }
    if (view.getUint32(4, true) !== 2) {
      return fail('gltf-version');
    }
    if (view.getUint32(8, true) > buffer.byteLength) {
      return fail('truncated');
    }
    const chunkLength = view.getUint32(12, true);
    if (view.getUint32(16, true) !== 0x4e4f534a || 20 + chunkLength > buffer.byteLength) {
      return fail('json-chunk');
    }
    text = new TextDecoder().decode(new Uint8Array(buffer, 20, chunkLength));
  } else {
    text = new TextDecoder().decode(new Uint8Array(buffer));
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail('json-syntax');
  }
  if (!isRecord(json) || !isRecord(json.asset) || typeof json.asset.version !== 'string') {
    return fail('missing-asset-block');
  }
  if (!json.asset.version.startsWith('2.')) {
    return fail('gltf-version');
  }
  const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  for (const extension of required) {
    if (typeof extension === 'string' && UNSUPPORTED_REQUIRED_EXTENSIONS.has(extension)) {
      return fail(`extension:${extension}`);
    }
  }
  return json;
}

function nodeSourceName(node: Object3D): string {
  const original = (node.userData as Record<string, unknown>).name;
  return typeof original === 'string' && original.length > 0 ? original : node.name;
}

function findLodTag(node: Object3D): number | null {
  let current: Object3D | null = node;
  while (current) {
    const tag = (current.userData as Record<string, unknown>).notreda_lod;
    if (typeof tag === 'number' && Number.isInteger(tag) && tag >= 0) {
      return tag;
    }
    current = current.parent;
  }
  return null;
}

/** Prefix of a visual binding target that names a material instead of a node. */
export const MATERIAL_BINDING_PREFIX = 'material:';

/**
 * The binding target a mesh belongs to: a node of that name on the way up to the root, or the
 * mesh's material when a binding addresses it as `material:<name>`. Library assets keep a part
 * that lights up or changes colour (an LED lens, a display segment) as a material of the body
 * mesh, not as a node of its own.
 */
function findBindingNode(node: Object3D, material: Material, bindingNodes: ReadonlySet<string>): string | null {
  if (bindingNodes.size === 0) {
    return null;
  }
  let current: Object3D | null = node;
  while (current) {
    const name = nodeSourceName(current);
    if (bindingNodes.has(name)) {
      return name;
    }
    current = current.parent;
  }
  const byMaterial = `${MATERIAL_BINDING_PREFIX}${material.name}`;
  return material.name.length > 0 && bindingNodes.has(byMaterial) ? byMaterial : null;
}

/**
 * Metadata of a component library asset. The library writes it on the root node of the scene:
 * `nl_component_id`, `nl_schema_version` and `nl_length_unit` ("metre"). The models of the
 * NOTREDA Component expansion packages carry the same facts as `notreda_component_id`,
 * `notreda_generator` (version of the asset convention), `notreda_units` ("m") and
 * `notreda_up_axis` ("+Y").
 */
function libraryRootMetadata(scene: Object3D): Record<string, unknown> | null {
  for (const child of scene.children) {
    const extras = child.userData as Record<string, unknown>;
    if (typeof extras.nl_component_id === 'string' && typeof extras.nl_schema_version === 'string') {
      const metadata: Record<string, unknown> = {
        formatVersion: extras.nl_schema_version,
        componentDefinitionId: extras.nl_component_id,
      };
      if (extras.nl_length_unit !== undefined) {
        metadata.units = extras.nl_length_unit === 'metre' ? 'm' : String(extras.nl_length_unit);
      }
      return metadata;
    }
    if (typeof extras.notreda_component_id === 'string' && typeof extras.notreda_generator === 'string') {
      const metadata: Record<string, unknown> = {
        formatVersion: extras.notreda_generator,
        componentDefinitionId: extras.notreda_component_id,
      };
      if (extras.notreda_units !== undefined) {
        metadata.units = String(extras.notreda_units);
      }
      if (extras.notreda_up_axis !== undefined) {
        metadata.upAxis = String(extras.notreda_up_axis);
      }
      return metadata;
    }
  }
  return null;
}

/**
 * One geometry with every instance of a GPU-instanced mesh in place. The engine draws the
 * parts of a component through its own instancing (one draw call per part for all components
 * of a type), so instances inside an asset are baked into the part.
 */
function bakeInstances(mesh: InstancedMesh): BufferGeometry {
  const copies: BufferGeometry[] = [];
  const matrix = new Matrix4();
  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    copies.push(mesh.geometry.clone().applyMatrix4(matrix));
  }
  const merged = copies.length > 0 ? mergeGeometries(copies, false) : null;
  for (const copy of copies) {
    copy.dispose();
  }
  return merged ?? mesh.geometry;
}

interface CacheEntry {
  promise: Promise<PreparedAsset>;
  asset: PreparedAsset | null;
}

export class AssetManager {
  readonly materials = new MaterialLibrary();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly baseUrl: string;
  private readonly fetchBinary: (url: string, relativePath: string) => Promise<ArrayBuffer>;
  private readonly validation: AssetValidationMode;
  private readonly maxFileBytes: number;
  private maxTextureSize: number;
  private readonly refineMaterial: ((material: Material) => Material) | null;
  private readonly refineGeometry: ((geometry: BufferGeometry, materialName: string) => void) | null;
  private disposed = false;

  constructor(options: AssetManagerOptions = {}) {
    this.refineMaterial = options.refineMaterial === undefined ? refineLibraryMaterial : options.refineMaterial;
    this.refineGeometry = options.refineGeometry === undefined ? refineLibraryGeometry : options.refineGeometry;
    this.baseUrl = options.baseUrl ?? '';
    this.fetchBinary = options.fetchBinary ?? defaultFetchBinary;
    this.validation = options.validation ?? 'strict';
    this.maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_ASSET_BYTES;
    this.maxTextureSize = options.maxTextureSize ?? 2048;
  }

  /** Loads (or returns the cached) prepared asset of a component definition. */
  load(definition: ResolvedDefinition): Promise<PreparedAsset> {
    if (this.disposed) {
      return Promise.reject(new EngineError('ENGINE_DISPOSED'));
    }
    const key = definition.id;
    const cached = this.cache.get(key);
    if (cached) {
      return cached.promise;
    }
    const entry: CacheEntry = { promise: Promise.resolve(null as unknown as PreparedAsset), asset: null };
    entry.promise = this.loadUncached(definition).then((asset) => {
      if (this.disposed || this.cache.get(key) !== entry) {
        this.disposeAsset(asset);
        throw new EngineError('ENGINE_DISPOSED');
      }
      entry.asset = asset;
      return asset;
    });
    // Rejections stay cached so that many instances of a broken asset do not reload it.
    entry.promise.catch(() => undefined);
    this.cache.set(key, entry);
    return entry.promise;
  }

  /** Synchronously returns an asset that has finished loading. */
  get(definitionId: string): PreparedAsset | undefined {
    return this.cache.get(definitionId)?.asset ?? undefined;
  }

  has(definitionId: string): boolean {
    return this.cache.has(definitionId);
  }

  /** Removes an asset from the cache and frees its GPU resources. */
  release(definitionId: string): void {
    const entry = this.cache.get(definitionId);
    if (!entry) {
      return;
    }
    this.cache.delete(definitionId);
    if (entry.asset) {
      this.disposeAsset(entry.asset);
    }
  }

  /** Changes the texture size limit. Applies to assets loaded afterwards. */
  setMaxTextureSize(size: number): void {
    this.maxTextureSize = Math.max(16, Math.floor(size));
  }

  getStats(): AssetStats {
    const geometries = new Set<BufferGeometry>();
    const textures = new Set<Texture>();
    let assets = 0;
    let bytes = 0;
    let totalLoadTimeMs = 0;
    for (const entry of this.cache.values()) {
      const asset = entry.asset;
      if (!asset) {
        continue;
      }
      assets += 1;
      bytes += asset.byteLength;
      totalLoadTimeMs += asset.loadTimeMs;
      for (const part of this.partsOf(asset)) {
        geometries.add(part.geometry);
      }
    }
    for (const material of this.materials.materials()) {
      for (const texture of texturesOf(material)) {
        textures.add(texture);
      }
    }
    return {
      assets,
      geometries: geometries.size,
      materials: this.materials.size,
      textures: textures.size,
      bytes,
      totalLoadTimeMs,
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.cache.values()) {
      if (entry.asset) {
        this.disposeAsset(entry.asset);
      }
    }
    this.cache.clear();
    this.materials.dispose();
  }

  private partsOf(asset: PreparedAsset): AssetPart[] {
    const parts = new Set<AssetPart>();
    for (const lod of asset.lods) {
      for (const part of lod.parts) {
        parts.add(part);
      }
    }
    for (const node of asset.dynamicNodes.values()) {
      for (const part of node.parts) {
        parts.add(part);
      }
    }
    return Array.from(parts);
  }

  private disposeAsset(asset: PreparedAsset): void {
    const geometries = new Set<BufferGeometry>();
    for (const part of this.partsOf(asset)) {
      geometries.add(part.geometry);
      this.materials.release(part.material);
    }
    for (const geometry of geometries) {
      geometry.dispose();
    }
  }

  private async loadUncached(definition: ResolvedDefinition): Promise<PreparedAsset> {
    const startedAt = now();
    const reference = definition.definition.asset;
    const definitionId = definition.id;
    if (!reference) {
      // Callers skip definitions without a model; reaching this point is a programming error.
      throw new EngineError('ASSET_LOAD_FAILED', { uri: '', reason: 'definition-has-no-model' });
    }

    const pathProblem = describeUnsafePath(reference.uri);
    if (pathProblem !== null) {
      throw new EngineError('ASSET_PATH_UNSAFE', { path: String(reference.uri).slice(0, 120), reason: pathProblem });
    }
    if (reference.format !== 'glb' && reference.format !== 'gltf') {
      throw new EngineError('ASSET_FORMAT_UNSUPPORTED', {
        uri: reference.uri,
        format: String(reference.format),
        reason: 'format',
      });
    }
    const unitScale = assetUnitToMillimeters(reference.units);
    if (unitScale === null) {
      throw new EngineError('ASSET_UNITS_UNSUPPORTED', { definitionId, units: String(reference.units) });
    }

    const url = resolveAssetUrl(this.baseUrl, reference.uri);
    let buffer: ArrayBuffer;
    try {
      buffer = await this.fetchBinary(url, reference.uri);
    } catch (error) {
      if (isEngineError(error)) {
        throw error;
      }
      throw new EngineError('ASSET_LOAD_FAILED', {
        uri: reference.uri,
        reason: error instanceof Error ? error.message.slice(0, 160) : 'fetch-failed',
      });
    }
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) {
      throw new EngineError('ASSET_LOAD_FAILED', { uri: reference.uri, reason: 'empty-file' });
    }
    if (buffer.byteLength > this.maxFileBytes) {
      throw new EngineError('ASSET_LOAD_FAILED', { uri: reference.uri, reason: 'file-too-large' });
    }

    readGltfJson(buffer, reference.format, reference.uri);

    // External resources referenced by a .gltf file must stay inside the asset's own folder.
    const resourceBase = resolveAssetUrl(this.baseUrl, `${relativeDirectory(reference.uri)}x`).slice(0, -1);
    const blocked: string[] = [];
    const manager = new LoadingManager();
    manager.setURLModifier((requested) => {
      if (requested.startsWith('data:') || requested.startsWith('blob:')) {
        return requested;
      }
      if (requested.startsWith(resourceBase) && describeUnsafePath(requested.slice(resourceBase.length)) === null) {
        return requested;
      }
      blocked.push(requested);
      return 'data:application/octet-stream;base64,';
    });

    let gltf: GLTF;
    try {
      gltf = await new GLTFLoader(manager).parseAsync(buffer, resourceBase);
    } catch (error) {
      if (blocked.length > 0) {
        throw new EngineError('ASSET_PATH_UNSAFE', { path: (blocked[0] as string).slice(0, 120), reason: 'external-resource' });
      }
      throw new EngineError('ASSET_LOAD_FAILED', {
        uri: reference.uri,
        reason: error instanceof Error ? error.message.slice(0, 160) : 'parse-failed',
      });
    }
    if (blocked.length > 0) {
      this.disposeScene(gltf.scene);
      throw new EngineError('ASSET_PATH_UNSAFE', { path: (blocked[0] as string).slice(0, 120), reason: 'external-resource' });
    }

    try {
      const asset = this.prepare(definition, gltf, unitScale, buffer.byteLength);
      asset.loadTimeMs = now() - startedAt;
      return asset;
    } catch (error) {
      this.disposeScene(gltf.scene);
      throw error;
    }
  }

  private disposeScene(scene: Object3D): void {
    scene.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        for (const texture of texturesOf(material)) {
          texture.dispose();
        }
        material.dispose();
      }
    });
  }

  private prepare(definition: ResolvedDefinition, gltf: GLTF, unitScale: number, byteLength: number): PreparedAsset {
    const definitionId = definition.id;
    const uri = definition.definition.asset?.uri ?? '';
    const issues: ValidationIssue[] = [];
    const metadataSeverity = this.validation === 'strict' ? 'error' : 'warning';
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);

    // Metadata ----------------------------------------------------------------------------
    const rawMetadata = (scene.userData as Record<string, unknown>).notreda;
    const metadata = isRecord(rawMetadata) ? rawMetadata : libraryRootMetadata(scene);
    if (!metadata || typeof metadata.formatVersion !== 'string') {
      issues.push(issue('ASSET_METADATA_MISSING', { uri, field: 'extras.notreda.formatVersion' }, { severity: metadataSeverity }));
    } else {
      if (metadata.formatVersion.split('.')[0] !== SUPPORTED_ASSET_FORMAT_MAJOR) {
        issues.push(issue('ASSET_FORMAT_UNSUPPORTED', { uri, format: metadata.formatVersion, reason: 'asset-format-version' }));
      }
      if (metadata.componentDefinitionId !== definitionId) {
        issues.push(
          issue(
            'ASSET_DEFINITION_MISMATCH',
            { uri, expected: definitionId, actual: String(metadata.componentDefinitionId).slice(0, 80) },
            { severity: metadataSeverity },
          ),
        );
      }
      if (metadata.units !== undefined && metadata.units !== 'm') {
        issues.push(issue('ASSET_UNITS_UNSUPPORTED', { definitionId, units: String(metadata.units).slice(0, 16) }));
      }
      // glTF is +Y up by definition; an asset that says otherwise was exported in another frame.
      if (metadata.upAxis !== undefined && metadata.upAxis !== '+Y') {
        issues.push(issue('ASSET_FORMAT_UNSUPPORTED', { uri, format: String(metadata.upAxis).slice(0, 16), reason: 'up-axis' }));
      }
    }

    // Parts -------------------------------------------------------------------------------
    const unitMatrix = new Matrix4().makeScale(unitScale, unitScale, unitScale);
    const untagged: AssetPart[] = [];
    const tagged = new Map<number, AssetPart[]>();
    const dynamicNodes = new Map<string, AssetDynamicNode>();
    const pinAnchors = new Map<string, AssetPinAnchor>();
    /** Anchor nodes that pins of the definition name (`anchorNode`), by node name. */
    const namedAnchors = new Map<string, AssetPinAnchor>();
    const wantedAnchorNodes = new Set<string>();
    for (const pin of definition.pins) {
      if (pin.definition.anchorNode !== undefined) {
        wantedAnchorNodes.add(pin.definition.anchorNode);
      }
    }
    const acquired: Material[] = [];
    const refined = new Map<Material, Material>();
    const refinedGeometries = new Set<BufferGeometry>();
    const worldPosition = new Vector3();

    scene.traverse((node) => {
      const pinId = (node.userData as Record<string, unknown>).notreda_pin_id;
      if (typeof pinId === 'string') {
        node.getWorldPosition(worldPosition);
        const position = worldPosition.clone().multiplyScalar(unitScale);
        if (pinAnchors.has(pinId)) {
          issues.push(issue('ID_DUPLICATE', { kind: 'pinAnchor', id: pinId }));
        } else {
          const anchor: AssetPinAnchor = { nodeName: nodeSourceName(node), position };
          const connector = connectorOfNode(node);
          if (connector !== undefined) {
            anchor.connector = connector;
          }
          pinAnchors.set(pinId, anchor);
        }
      } else if (wantedAnchorNodes.size > 0) {
        const name = nodeSourceName(node);
        if (wantedAnchorNodes.has(name) && !namedAnchors.has(name)) {
          node.getWorldPosition(worldPosition);
          const anchor: AssetPinAnchor = { nodeName: name, position: worldPosition.clone().multiplyScalar(unitScale) };
          const connector = connectorOfNode(node);
          if (connector !== undefined) {
            anchor.connector = connector;
          }
          namedAnchors.set(name, anchor);
        }
      }

      const mesh = node as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      if (!mesh.geometry.getAttribute('position')) {
        return;
      }
      const geometry = (mesh as InstancedMesh).isInstancedMesh ? bakeInstances(mesh as InstancedMesh) : mesh.geometry;
      if (!geometry.getAttribute('normal')) {
        geometry.computeVertexNormals();
      }
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const originalMaterial = Array.isArray(mesh.material) ? (mesh.material[0] as Material) : mesh.material;
      // A geometry that several meshes of the file share is refined once.
      if (this.refineGeometry && !refinedGeometries.has(geometry)) {
        refinedGeometries.add(geometry);
        this.refineGeometry(geometry, originalMaterial.name);
      }
      // The same material object may be used by several meshes of the file: refine it once.
      let sourceMaterial = refined.get(originalMaterial);
      if (!sourceMaterial) {
        sourceMaterial = this.refineMaterial ? this.refineMaterial(originalMaterial) : originalMaterial;
        refined.set(originalMaterial, sourceMaterial);
        if (sourceMaterial !== originalMaterial) {
          // Meshes that are not turned into parts are disposed through their own material.
          mesh.material = sourceMaterial;
        }
      } else if (sourceMaterial !== originalMaterial) {
        mesh.material = sourceMaterial;
      }
      this.limitTextures(sourceMaterial);
      const material = this.materials.acquire(sourceMaterial);
      acquired.push(material);
      const index = geometry.getIndex();
      const part: AssetPart = {
        name: nodeSourceName(mesh),
        geometry,
        material,
        matrix: new Matrix4().multiplyMatrices(unitMatrix, mesh.matrixWorld),
        triangles: Math.floor((index ? index.count : geometry.getAttribute('position').count) / 3),
      };
      const bindingNode = findBindingNode(mesh, sourceMaterial, definition.bindingNodes);
      if (bindingNode !== null) {
        const dynamic = dynamicNodes.get(bindingNode);
        if (dynamic) {
          dynamic.parts.push(part);
        } else {
          dynamicNodes.set(bindingNode, { name: bindingNode, parts: [part], bounds: new Box3() });
        }
        return;
      }
      const lodTag = findLodTag(mesh);
      if (lodTag === null) {
        untagged.push(part);
      } else {
        const list = tagged.get(lodTag);
        if (list) {
          list.push(part);
        } else {
          tagged.set(lodTag, [part]);
        }
      }
    });

    const fail = (): never => {
      for (const material of acquired) {
        this.materials.release(material);
      }
      throw EngineError.fromIssues(issues);
    };

    const levels = Array.from(tagged.keys()).sort((a, b) => a - b);
    const lods: AssetLodLevel[] =
      levels.length === 0
        ? [{ level: 0, parts: untagged, triangles: 0 }]
        : levels.map((level) => ({ level, parts: [...untagged, ...(tagged.get(level) as AssetPart[])], triangles: 0 }));
    for (const lod of lods) {
      lod.triangles = lod.parts.reduce((sum, part) => sum + part.triangles, 0);
    }
    const dynamicPartCount = Array.from(dynamicNodes.values()).reduce((sum, node) => sum + node.parts.length, 0);
    if ((lods[0] as AssetLodLevel).parts.length + dynamicPartCount === 0) {
      issues.push(issue('ASSET_EMPTY', { uri }));
      fail();
    }

    // Bounds and scale --------------------------------------------------------------------
    const bounds = new Box3();
    const partBox = new Box3();
    const boundParts = [...(lods[0] as AssetLodLevel).parts, ...Array.from(dynamicNodes.values()).flatMap((node) => node.parts)];
    for (const part of boundParts) {
      partBox.copy(part.geometry.boundingBox as Box3).applyMatrix4(part.matrix);
      bounds.union(partBox);
    }
    for (const node of dynamicNodes.values()) {
      for (const part of node.parts) {
        node.bounds.union(partBox.copy(part.geometry.boundingBox as Box3).applyMatrix4(part.matrix));
      }
    }
    for (const nodeName of definition.displayNodes) {
      const node = dynamicNodes.get(nodeName);
      if (!node || node.parts.every((part) => part.geometry.getAttribute('uv'))) {
        continue;
      }
      const frame = pictureFrame(node.bounds, bounds);
      for (const part of node.parts) {
        projectPicture(part.geometry, part.matrix, node.bounds, frame);
      }
    }
    const assetSize = bounds.getSize(new Vector3());
    const expected = definition.definition.dimensions;
    const assetLargest = Math.max(assetSize.x, assetSize.y, assetSize.z);
    const expectedLargest = Math.max(expected.x, expected.y, expected.z);
    const ratio = assetLargest / expectedLargest;
    if (!(ratio > 0.5 && ratio < 2)) {
      issues.push(
        issue('ASSET_SCALE_MISMATCH', {
          uri,
          assetSize: `${assetSize.x.toFixed(2)} x ${assetSize.y.toFixed(2)} x ${assetSize.z.toFixed(2)} mm`,
          expectedSize: `${expected.x} x ${expected.y} x ${expected.z} mm`,
          ratio: Number(ratio.toPrecision(4)),
        }),
      );
    } else {
      const axes: Array<[number, number]> = [
        [assetSize.x, expected.x],
        [assetSize.y, expected.y],
        [assetSize.z, expected.z],
      ];
      if (axes.some(([actual, wanted]) => Math.abs(actual - wanted) > Math.max(1, wanted * 0.1))) {
        issues.push(
          issue(
            'ASSET_SCALE_MISMATCH',
            {
              uri,
              assetSize: `${assetSize.x.toFixed(2)} x ${assetSize.y.toFixed(2)} x ${assetSize.z.toFixed(2)} mm`,
              expectedSize: `${expected.x} x ${expected.y} x ${expected.z} mm`,
              ratio: Number(ratio.toPrecision(4)),
            },
            { severity: 'warning' },
          ),
        );
      }
    }

    // Pin anchors -------------------------------------------------------------------------
    const pinConnectors = new Map<string, string>();
    for (const pin of definition.pins) {
      const anchorNode = pin.definition.anchorNode;
      // A node tagged with the pin's ID, or the node the pin names (library assets).
      const anchor = pinAnchors.get(pin.id) ?? (anchorNode !== undefined ? namedAnchors.get(anchorNode) : undefined);
      if (anchor?.connector !== undefined) {
        pinConnectors.set(pin.id, anchor.connector);
      }
      if (anchorNode !== undefined) {
        if (!anchor) {
          issues.push(issue('ASSET_PIN_ANCHOR_MISSING', { uri, pinId: pin.id, node: anchorNode }));
          continue;
        }
        if (anchor.nodeName !== anchorNode) {
          issues.push(
            issue('ASSET_PIN_ANCHOR_MISMATCH', { uri, pinId: pin.id, node: anchorNode, reason: `node:${anchor.nodeName}` }),
          );
          continue;
        }
      }
      if (anchor) {
        const distance = anchor.position.distanceTo(pin.position);
        if (distance > PIN_ANCHOR_TOLERANCE_MM) {
          issues.push(
            issue('ASSET_PIN_ANCHOR_MISMATCH', {
              uri,
              pinId: pin.id,
              node: anchor.nodeName,
              reason: `distance:${distance.toFixed(3)}mm`,
            }),
          );
        }
      }
    }
    for (const [pinId, anchor] of pinAnchors) {
      if (!definition.pinById.has(pinId)) {
        issues.push(issue('ASSET_PIN_ANCHOR_UNKNOWN', { uri, pinId, node: anchor.nodeName }));
      }
    }

    // Visual binding targets --------------------------------------------------------------
    for (const nodeName of definition.bindingNodes) {
      if (!dynamicNodes.has(nodeName)) {
        issues.push(issue('ASSET_BINDING_NODE_MISSING', { uri, node: nodeName }));
      }
    }

    if (hasErrors(issues)) {
      fail();
    }

    return {
      definitionId,
      definitionVersion: definition.definition.version,
      uri,
      lods,
      dynamicNodes,
      pinAnchors,
      pinConnectors,
      bounds,
      metadata,
      warnings: issues,
      loadTimeMs: 0,
      byteLength,
    };
  }

  /** Downscales oversized textures. Only possible where a 2D canvas is available. */
  private limitTextures(material: Material): void {
    if (typeof document === 'undefined') {
      return;
    }
    for (const texture of texturesOf(material)) {
      const image = texture.image as { width?: number; height?: number } | null | undefined;
      const width = image?.width ?? 0;
      const height = image?.height ?? 0;
      const largest = Math.max(width, height);
      if (largest <= this.maxTextureSize || largest === 0) {
        continue;
      }
      const scale = this.maxTextureSize / largest;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        continue;
      }
      context.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      const closable = image as { close?: () => void };
      if (typeof closable.close === 'function') {
        closable.close();
      }
      texture.image = canvas;
      texture.needsUpdate = true;
    }
  }
}

/** Computes the texture edge limit after downscaling, used by tests and documentation. */
export function limitedTextureSize(width: number, height: number, maxSize: number): { width: number; height: number } {
  const largest = Math.max(width, height);
  if (largest <= maxSize || largest === 0) {
    return { width, height };
  }
  const scale = maxSize / largest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
