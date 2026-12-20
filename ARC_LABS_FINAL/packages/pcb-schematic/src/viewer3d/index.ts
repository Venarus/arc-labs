/**
 * @notreda/pcb-schematic/viewer3d – Three.js PCB scene builder and view
 * (no React). Requires the peer dependency "three".
 */
export {
  attachModel,
  buildPcbScene,
  type ModelPlacement,
  type ModelResolution,
  type ModelSlot,
  type PcbSceneOptions,
  type PcbSceneResult,
  type ViewerQuality,
} from './buildPcbScene';
export { Pcb3DView, isWebglAvailable, type Pcb3DViewOptions, type Projection, type ViewPreset } from './Pcb3DView';
