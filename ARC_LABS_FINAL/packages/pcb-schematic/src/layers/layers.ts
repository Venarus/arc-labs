/**
 * PCB layer system.
 *
 * Supported stackups: 1 copper layer (top or bottom), 2 layers, 4 layers.
 * More layers can be added by extending CopperLayerId / COPPER_ORDER – every
 * engine iterates over `stackup.copperLayers` and uses bit masks from this file.
 */
import type { BoardSide, CopperLayerId, PcbLayerId, PcbStackup } from '../shared/types';

export type LayerKind = 'copper' | 'mask' | 'silk' | 'paste' | 'outline' | 'mechanical' | 'courtyard';

export interface LayerInfo {
  id: PcbLayerId;
  /** Localisation key of the display name. */
  nameKey: string;
  kind: LayerKind;
  side: BoardSide | 'inner' | 'both';
  /** Default display colour (configurable per editor instance). */
  color: string;
}

export const LAYERS: Record<PcbLayerId, LayerInfo> = {
  top_copper: { id: 'top_copper', nameKey: 'layer.top_copper', kind: 'copper', side: 'top', color: '#c8604e' },
  inner1_copper: { id: 'inner1_copper', nameKey: 'layer.inner1_copper', kind: 'copper', side: 'inner', color: '#b99b42' },
  inner2_copper: { id: 'inner2_copper', nameKey: 'layer.inner2_copper', kind: 'copper', side: 'inner', color: '#5ea67c' },
  bottom_copper: { id: 'bottom_copper', nameKey: 'layer.bottom_copper', kind: 'copper', side: 'bottom', color: '#4c86c9' },
  top_mask: { id: 'top_mask', nameKey: 'layer.top_mask', kind: 'mask', side: 'top', color: '#8a5a9a' },
  bottom_mask: { id: 'bottom_mask', nameKey: 'layer.bottom_mask', kind: 'mask', side: 'bottom', color: '#5a7a9a' },
  top_silk: { id: 'top_silk', nameKey: 'layer.top_silk', kind: 'silk', side: 'top', color: '#e8e8e8' },
  bottom_silk: { id: 'bottom_silk', nameKey: 'layer.bottom_silk', kind: 'silk', side: 'bottom', color: '#aaa7cc' },
  top_paste: { id: 'top_paste', nameKey: 'layer.top_paste', kind: 'paste', side: 'top', color: '#9a9a9a' },
  bottom_paste: { id: 'bottom_paste', nameKey: 'layer.bottom_paste', kind: 'paste', side: 'bottom', color: '#7d8791' },
  outline: { id: 'outline', nameKey: 'layer.outline', kind: 'outline', side: 'both', color: '#d9c45a' },
  mechanical: { id: 'mechanical', nameKey: 'layer.mechanical', kind: 'mechanical', side: 'both', color: '#8f949c' },
  top_courtyard: { id: 'top_courtyard', nameKey: 'layer.top_courtyard', kind: 'courtyard', side: 'top', color: '#7d6a9a' },
  bottom_courtyard: { id: 'bottom_courtyard', nameKey: 'layer.bottom_courtyard', kind: 'courtyard', side: 'bottom', color: '#5f6a8a' },
};

/** Physical order of copper layers from top to bottom. */
export const COPPER_ORDER: readonly CopperLayerId[] = ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper'];

/** Display / panel order of all layers. */
export const LAYER_ORDER: readonly PcbLayerId[] = [
  'top_copper',
  'inner1_copper',
  'inner2_copper',
  'bottom_copper',
  'top_silk',
  'bottom_silk',
  'top_mask',
  'bottom_mask',
  'top_paste',
  'bottom_paste',
  'top_courtyard',
  'bottom_courtyard',
  'outline',
  'mechanical',
];

export const SUPPORTED_STACKUPS: readonly CopperLayerId[][] = [
  ['top_copper'],
  ['bottom_copper'],
  ['top_copper', 'bottom_copper'],
  ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper'],
];

export function copperLayerBit(layer: CopperLayerId): number {
  return 1 << COPPER_ORDER.indexOf(layer);
}

export function stackupMask(stackup: PcbStackup): number {
  let mask = 0;
  for (const layer of stackup.copperLayers) {
    mask |= copperLayerBit(layer);
  }
  return mask;
}

export function isCopperLayer(layer: PcbLayerId): layer is CopperLayerId {
  return LAYERS[layer]?.kind === 'copper';
}

export function isSupportedStackup(stackup: PcbStackup): boolean {
  return SUPPORTED_STACKUPS.some(
    (candidate) =>
      candidate.length === stackup.copperLayers.length && candidate.every((layer, index) => stackup.copperLayers[index] === layer),
  );
}

export function hasCopperLayer(stackup: PcbStackup, layer: CopperLayerId): boolean {
  return stackup.copperLayers.includes(layer);
}

/** Outer copper layer for a mounting side, or null when the stackup has no copper there. */
export function outerCopperLayer(stackup: PcbStackup, side: BoardSide): CopperLayerId | null {
  const layer: CopperLayerId = side === 'top' ? 'top_copper' : 'bottom_copper';
  return hasCopperLayer(stackup, layer) ? layer : null;
}

/** Layers that exist for a stackup, in display order. */
export function layersForStackup(stackup: PcbStackup): PcbLayerId[] {
  return LAYER_ORDER.filter((layer) => !isCopperLayer(layer) || hasCopperLayer(stackup, layer));
}

/** Next copper layer when the user toggles layers while routing. */
export function nextCopperLayer(stackup: PcbStackup, current: CopperLayerId): CopperLayerId {
  const layers = stackup.copperLayers;
  const index = layers.indexOf(current);
  return layers[(index + 1) % layers.length] ?? current;
}

export function sideOfLayer(layer: PcbLayerId): BoardSide | 'inner' | 'both' {
  return LAYERS[layer].side;
}

export interface LayerViewState {
  visible: Record<PcbLayerId, boolean>;
  colors: Record<PcbLayerId, string>;
  active: CopperLayerId;
}

export function defaultLayerViewState(stackup: PcbStackup): LayerViewState {
  const visible = {} as Record<PcbLayerId, boolean>;
  const colors = {} as Record<PcbLayerId, string>;
  for (const layer of LAYER_ORDER) {
    const kind = LAYERS[layer].kind;
    visible[layer] = kind !== 'paste' && kind !== 'mask' && kind !== 'courtyard';
    colors[layer] = LAYERS[layer].color;
  }
  return { visible, colors, active: stackup.copperLayers[0] ?? 'top_copper' };
}
