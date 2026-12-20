import { type ReactNode } from 'react';
import { defaultLayerViewState, LAYERS, layersForStackup, isCopperLayer, type LayerViewState } from '../../layers/layers';
import type { CopperLayerId, PcbLayerId, PcbStackup } from '../../shared/types';
import { Icon, Panel, useTranslator } from '../kit';

export interface LayerPanelProps {
  stackup: PcbStackup;
  layers: LayerViewState;
  locale?: string;
  onChange(next: LayerViewState): void;
}

/** Layer list: visibility, active copper layer and display colour ("Katmanlar"). */
export function LayerPanel(props: LayerPanelProps): ReactNode {
  const t = useTranslator(props.locale);
  const { layers } = props;
  const list = layersForStackup(props.stackup);
  const setVisible = (layer: PcbLayerId, visible: boolean): void => {
    props.onChange({ ...layers, visible: { ...layers.visible, [layer]: visible } });
  };
  /** Shows the layers a predicate accepts and hides the rest; colours and the active layer stay. */
  const showOnly = (accept: (layer: PcbLayerId) => boolean): void => {
    const visible = { ...layers.visible };
    for (const layer of list) {
      visible[layer] = accept(layer) || layer === layers.active;
    }
    props.onChange({ ...layers, visible });
  };
  const standard = defaultLayerViewState(props.stackup).visible;
  // One click each: everything, only what matters for routing (copper and the board edge), the usual view.
  const presets = (
    <span className="nl-layers__presets" role="group" aria-label={t('ui.layers.presets')}>
      <button type="button" title={t('ui.layers.presetAllHint')} data-testid="layer-preset-all" onClick={() => showOnly(() => true)}>
        {t('ui.layers.presetAll')}
      </button>
      <button type="button" title={t('ui.layers.presetCopperHint')} data-testid="layer-preset-copper" onClick={() => showOnly((layer) => isCopperLayer(layer) || layer === 'outline')}>
        {t('ui.layers.presetCopper')}
      </button>
      <button type="button" title={t('ui.layers.presetDefaultHint')} data-testid="layer-preset-default" onClick={() => showOnly((layer) => standard[layer])}>
        {t('ui.layers.presetDefault')}
      </button>
    </span>
  );
  return (
    <Panel title={t('ui.term.layers')} testId="layer-panel" actions={presets}>
      <ul className="nl-layers">
        {list.map((layer) => {
          const info = LAYERS[layer];
          const name = t(info.nameKey);
          const copper = isCopperLayer(layer);
          const active = layers.active === layer;
          return (
            <li key={layer} className={`nl-layers__row${active ? ' nl-layers__row--active' : ''}`} data-testid={`layer-${layer}`}>
              <button
                type="button"
                className="nl-layers__eye"
                title={layers.visible[layer] ? t('ui.layers.hide', { layer: name }) : t('ui.layers.show', { layer: name })}
                aria-label={layers.visible[layer] ? t('ui.layers.hide', { layer: name }) : t('ui.layers.show', { layer: name })}
                aria-pressed={layers.visible[layer]}
                data-testid={`layer-eye-${layer}`}
                onClick={() => setVisible(layer, !layers.visible[layer])}
              >
                <Icon name={layers.visible[layer] ? 'eye' : 'eyeOff'} size={15} />
              </button>
              <input
                type="color"
                className="nl-layers__swatch"
                value={layers.colors[layer]}
                title={t('ui.layers.color', { layer: name })}
                aria-label={t('ui.layers.color', { layer: name })}
                onChange={(event) => props.onChange({ ...layers, colors: { ...layers.colors, [layer]: event.target.value } })}
              />
              {copper ? (
                <button
                  type="button"
                  className="nl-layers__name"
                  title={t('ui.layers.activate', { layer: name })}
                  aria-pressed={active}
                  data-testid={`layer-activate-${layer}`}
                  onClick={() => props.onChange({ ...layers, active: layer as CopperLayerId, visible: { ...layers.visible, [layer]: true } })}
                >
                  {name}
                </button>
              ) : (
                <span className="nl-layers__name nl-layers__name--passive">{name}</span>
              )}
              {active ? <span className="nl-layers__active">{t('ui.layers.active')}</span> : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
