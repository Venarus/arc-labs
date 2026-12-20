import { type ReactNode } from 'react';
import { polygonAreaMm2 } from '../../geometry/polygon';
import type { PcbSchematicModule } from '../../integration/module';
import { LAYERS, SUPPORTED_STACKUPS } from '../../layers/layers';
import { boardBounds } from '../../pcb/model';
import { setBoardRectangle, setBoardThickness, setDesignRules, setFootprintPlacement, setStackup, setTrackWidth, updatePcbText, updateZone } from '../../pcb/operations';
import { batch, type EditCommand } from '../../shared/commands';
import type { CopperLayerId, DesignRules, LocaleCode, PcbLayerId, Project, SelectionItem } from '../../shared/types';
import { formatDecimal, localizeDecimals } from '../format';
import { CheckField, Field, Panel, SelectField, useTranslator } from '../kit';

export interface PcbPropertiesProps {
  module: PcbSchematicModule;
  project: Project;
  items: readonly SelectionItem[];
  locale?: string;
  onError?(message: string): void;
}

const RULE_KEYS: Array<keyof DesignRules> = [
  'minTrackWidth',
  'minClearance',
  'minViaDiameter',
  'minViaDrill',
  'minAnnularRing',
  'minHoleDiameter',
  'minCopperToEdge',
  'minHoleToHole',
  'defaultTrackWidth',
  'defaultViaDiameter',
  'defaultViaDrill',
];

function positive(value: string): number | null {
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function finite(value: string): number | null {
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Properties of the selected PCB object, or board / stackup / design rules when nothing is selected. */
export function PcbProperties(props: PcbPropertiesProps): ReactNode {
  const { module, project, items } = props;
  const t = useTranslator(props.locale);
  const locale: LocaleCode = props.locale === 'en' ? 'en' : 'tr';
  const context = module.pcbContext();
  const { pcb } = project;

  const dispatch = (build: () => EditCommand): void => {
    try {
      module.dispatch(build());
    } catch (error) {
      props.onError?.(error instanceof Error ? error.message : String(error));
    }
  };
  const netOptions = [
    { value: '', label: t('ui.props.noNet') },
    ...project.nets.map((net) => ({ value: net.id, label: net.name })).sort((a, b) => a.label.localeCompare(b.label, locale)),
  ];
  const copperOptions = pcb.stackup.copperLayers.map((layer) => ({ value: layer, label: t(LAYERS[layer].nameKey) }));
  const netName = (netId: string | null): string => project.nets.find((net) => net.id === netId)?.name ?? '–';

  if (items.length === 0) {
    const bounds = boardBounds(pcb);
    const isRectangle = bounds !== null && pcb.board.outline.length === 4 && pcb.board.outline.every((point) => (point.x === bounds.minX || point.x === bounds.maxX) && (point.y === bounds.minY || point.y === bounds.maxY));
    const width = bounds ? bounds.maxX - bounds.minX : 0;
    const height = bounds ? bounds.maxY - bounds.minY : 0;
    const stackupKey = pcb.stackup.copperLayers.join('+');
    return (
      <>
        <Panel title={t('ui.props.board')} testId="pcb-properties">
          <Field
            label={t('ui.props.boardWidth')}
            value={Number(width.toFixed(3))}
            type="number"
            step={1}
            suffix="mm"
            disabled={!isRectangle}
            testId="board-width"
            onCommit={(value) => {
              const next = positive(value);
              if (next !== null && bounds) {
                dispatch(() => setBoardRectangle(project, bounds.minX, bounds.minY, next, height));
              }
            }}
          />
          <Field
            label={t('ui.props.boardHeight')}
            value={Number(height.toFixed(3))}
            type="number"
            step={1}
            suffix="mm"
            disabled={!isRectangle}
            testId="board-height"
            onCommit={(value) => {
              const next = positive(value);
              if (next !== null && bounds) {
                dispatch(() => setBoardRectangle(project, bounds.minX, bounds.minY, width, next));
              }
            }}
          />
          {!isRectangle ? <p className="nl-hint">{t('ui.props.polygonBoard', { corners: pcb.board.outline.length })}</p> : <p className="nl-hint" data-testid="board-fit-hint">{t('ui.props.boardFitHint')}</p>}
          <Field
            label={t('ui.props.boardThickness')}
            value={pcb.board.thickness}
            type="number"
            step={0.1}
            suffix="mm"
            testId="board-thickness"
            onCommit={(value) => {
              const next = positive(value);
              if (next !== null) {
                dispatch(() => setBoardThickness(project, next));
              }
            }}
          />
          <SelectField
            label={t('ui.props.stackup')}
            value={stackupKey}
            testId="board-stackup"
            options={SUPPORTED_STACKUPS.map((layers) => ({
              value: layers.join('+'),
              label: layers.length === 1 ? t('ui.props.stackup1', { layer: t(LAYERS[layers[0] as CopperLayerId].nameKey) }) : t(`ui.props.stackup${layers.length}`),
            }))}
            onChange={(value) => dispatch(() => setStackup(project, value.split('+') as CopperLayerId[]))}
          />
          {pcb.stackup.copperLayers.length === 4 ? <p className="nl-hint nl-hint--warn">{t('ui.experimental.fourLayer')}</p> : null}
          <p className="nl-hint">{t('ui.props.boardStats', { area: formatDecimal(polygonAreaMm2(pcb.board.outline), locale, 1), footprints: pcb.footprints.length, tracks: pcb.tracks.length, vias: pcb.vias.length })}</p>
        </Panel>
        <Panel title={t('ui.props.rules')} defaultOpen={false} testId="design-rules">
          {RULE_KEYS.map((key) => (
            <Field
              key={key}
              label={t(`ui.rule.${key}`)}
              value={pcb.rules[key]}
              type="number"
              step={0.05}
              suffix="mm"
              testId={`rule-${key}`}
              onCommit={(value) => {
                const next = positive(value);
                if (next !== null) {
                  dispatch(() => setDesignRules(project, { ...pcb.rules, [key]: next }));
                }
              }}
            />
          ))}
        </Panel>
      </>
    );
  }

  if (items.length > 1) {
    const tracks = items.filter((item) => item.kind === 'track').map((item) => item.id);
    return (
      <Panel title={t('ui.props.title')} testId="pcb-properties">
        <p className="nl-hint">{t('ui.props.multiple', { count: items.length })}</p>
        {tracks.length > 0 ? (
          <Field
            label={t('ui.term.trackWidth')}
            value=""
            type="number"
            step={0.05}
            suffix="mm"
            onCommit={(value) => {
              const width = positive(value);
              if (width !== null) {
                dispatch(() => setTrackWidth(project, context, { ids: tracks, width }).command);
              }
            }}
          />
        ) : null}
      </Panel>
    );
  }

  const item = items[0] as SelectionItem;

  if (item.kind === 'footprint') {
    const instance = pcb.footprints.find((entry) => entry.id === item.id);
    if (!instance) {
      return null;
    }
    const component = project.components.find((entry) => entry.id === instance.componentId);
    const definition = module.footprints.get(instance.footprintId);
    const place = (changes: Parameters<typeof setFootprintPlacement>[2]['changes']): void => dispatch(() => setFootprintPlacement(project, context, { id: instance.id, changes }).command);
    return (
      <Panel title={t('ui.term.footprint')} testId="pcb-properties">
        <p className="nl-props__heading">
          {component ? `${component.reference} · ${component.value}` : t('ui.props.mechanical')}
        </p>
        <p className="nl-hint">{definition ? `${localizeDecimals(definition.name[locale], locale)} (${definition.packageName})` : instance.footprintId}</p>
        {definition && definition.verification.status === 'unverified' ? <p className="nl-hint nl-hint--warn">{t('ui.props.unverifiedFootprint')}</p> : null}
        <Field label="X" value={instance.x} type="number" step={0.1} suffix="mm" testId="fp-x" onCommit={(value) => { const x = finite(value); if (x !== null) { place({ x }); } }} />
        <Field label="Y" value={instance.y} type="number" step={0.1} suffix="mm" testId="fp-y" onCommit={(value) => { const y = finite(value); if (y !== null) { place({ y }); } }} />
        <Field label={t('ui.props.rotation')} value={instance.rotation} type="number" step={45} suffix="°" testId="fp-rotation" onCommit={(value) => { const rotation = finite(value); if (rotation !== null) { place({ rotation }); } }} />
        <SelectField
          label={t('ui.props.side')}
          value={instance.side}
          testId="fp-side"
          options={[
            { value: 'top', label: t('ui.props.sideTop') },
            { value: 'bottom', label: t('ui.props.sideBottom') },
          ]}
          onChange={(value) => place({ side: value === 'bottom' ? 'bottom' : 'top' })}
        />
        <CheckField label={t('ui.props.locked')} checked={instance.locked ?? false} onChange={(checked) => place({ locked: checked })} />
      </Panel>
    );
  }

  if (item.kind === 'track') {
    const track = pcb.tracks.find((entry) => entry.id === item.id);
    if (!track) {
      return null;
    }
    const length = Math.hypot(track.x2 - track.x1, track.y2 - track.y1);
    return (
      <Panel title={t('ui.term.track')} testId="pcb-properties">
        <p className="nl-props__heading">{netName(track.netId)}</p>
        <Field
          label={t('ui.term.trackWidth')}
          value={track.width}
          type="number"
          step={0.05}
          suffix="mm"
          testId="track-width"
          onCommit={(value) => {
            const width = positive(value);
            if (width !== null) {
              dispatch(() => setTrackWidth(project, context, { ids: [track.id], width }).command);
            }
          }}
        />
        <p className="nl-hint">{t('ui.props.trackInfo', { layer: t(LAYERS[track.layer].nameKey), length: formatDecimal(length, locale, 3) })}</p>
      </Panel>
    );
  }

  if (item.kind === 'via') {
    const via = pcb.vias.find((entry) => entry.id === item.id);
    if (!via) {
      return null;
    }
    const update = (changes: Partial<typeof via>): void => dispatch(() => batch(t('ui.term.via'), [{ type: 'pcb.item.update', kind: 'via', id: via.id, changes }]));
    return (
      <Panel title={t('ui.term.via')} testId="pcb-properties">
        <p className="nl-props__heading">{netName(via.netId)}</p>
        <Field label={t('ui.props.viaDiameter')} value={via.diameter} type="number" step={0.05} suffix="mm" onCommit={(value) => { const diameter = positive(value); if (diameter !== null && diameter > via.drill) { update({ diameter }); } }} />
        <Field label={t('ui.props.drill')} value={via.drill} type="number" step={0.05} suffix="mm" onCommit={(value) => { const drill = positive(value); if (drill !== null && drill < via.diameter) { update({ drill }); } }} />
        <p className="nl-hint">{t('ui.props.viaThrough')}</p>
      </Panel>
    );
  }

  if (item.kind === 'zone') {
    const zone = pcb.zones.find((entry) => entry.id === item.id);
    if (!zone) {
      return null;
    }
    const update = (changes: Parameters<typeof updateZone>[2]['changes']): void => dispatch(() => updateZone(project, context, { id: zone.id, changes }).command);
    return (
      <Panel title={t('ui.term.zone')} testId="pcb-properties">
        <SelectField label={t('ui.props.net')} value={zone.netId ?? ''} options={netOptions} testId="zone-net" onChange={(value) => update({ netId: value === '' ? null : value })} />
        <SelectField label={t('ui.props.layer')} value={zone.layer} options={copperOptions} onChange={(value) => update({ layer: value as CopperLayerId })} />
        <Field label={t('ui.rule.minClearance')} value={zone.clearance} type="number" step={0.05} suffix="mm" onCommit={(value) => { const clearance = positive(value); if (clearance !== null) { update({ clearance }); } }} />
        <Field label={t('ui.props.zoneMinWidth')} value={zone.minWidth} type="number" step={0.05} suffix="mm" onCommit={(value) => { const minWidth = positive(value); if (minWidth !== null) { update({ minWidth }); } }} />
        <Field label={t('ui.props.zonePriority')} value={zone.priority} type="number" step={1} onCommit={(value) => { const priority = finite(value); if (priority !== null) { update({ priority: Math.round(priority) }); } }} />
        <CheckField label={t('ui.props.thermalRelief')} checked={zone.thermalRelief.enabled} onChange={(checked) => update({ thermalRelief: { ...zone.thermalRelief, enabled: checked } })} />
        <p className={`nl-hint${zone.fill ? '' : ' nl-hint--warn'}`}>
          {zone.fill ? t('ui.props.zoneFilled', { islands: zone.fill.polygons.length, removed: zone.fill.removedIslands }) : t('ui.props.zoneNotFilled')}
        </p>
      </Panel>
    );
  }

  if (item.kind === 'hole') {
    const hole = pcb.holes.find((entry) => entry.id === item.id);
    if (!hole) {
      return null;
    }
    const update = (changes: Partial<typeof hole>): void => dispatch(() => batch(t('ui.tool.hole'), [{ type: 'pcb.item.update', kind: 'hole', id: hole.id, changes }]));
    return (
      <Panel title={t('ui.tool.hole')} testId="pcb-properties">
        <Field label="X" value={hole.x} type="number" step={0.1} suffix="mm" onCommit={(value) => { const x = finite(value); if (x !== null) { update({ x }); } }} />
        <Field label="Y" value={hole.y} type="number" step={0.1} suffix="mm" onCommit={(value) => { const y = finite(value); if (y !== null) { update({ y }); } }} />
        <Field label={t('ui.props.holeDiameter')} value={hole.diameter} type="number" step={0.1} suffix="mm" testId="hole-diameter" onCommit={(value) => { const diameter = positive(value); if (diameter !== null) { update({ diameter }); } }} />
        <CheckField label={t('ui.props.plated')} checked={hole.plated} onChange={(checked) => update({ plated: checked, padDiameter: checked ? Math.max(hole.padDiameter, hole.diameter + 1.2) : 0 })} />
        {hole.plated ? <Field label={t('ui.props.padDiameter')} value={hole.padDiameter} type="number" step={0.1} suffix="mm" onCommit={(value) => { const padDiameter = positive(value); if (padDiameter !== null && padDiameter > hole.diameter) { update({ padDiameter }); } }} /> : null}
      </Panel>
    );
  }

  if (item.kind === 'pcbText') {
    const text = pcb.texts.find((entry) => entry.id === item.id);
    if (!text) {
      return null;
    }
    const update = (changes: Parameters<typeof updatePcbText>[2]['changes']): void => dispatch(() => updatePcbText(project, context, { id: text.id, changes }).command);
    const layerOptions: Array<{ value: PcbLayerId; label: string }> = (['top_silk', 'bottom_silk', 'top_copper', 'bottom_copper'] as PcbLayerId[])
      .filter((layer) => LAYERS[layer].kind !== 'copper' || pcb.stackup.copperLayers.includes(layer as CopperLayerId))
      .map((layer) => ({ value: layer, label: t(LAYERS[layer].nameKey) }));
    return (
      <Panel title={t('ui.tool.silkText')} testId="pcb-properties">
        <Field label={t('ui.props.text')} value={text.text} testId="pcbtext-text" onCommit={(value) => value.trim() !== '' && update({ text: value.trim() })} />
        <Field label={t('ui.props.textSize')} value={text.size} type="number" step={0.1} suffix="mm" onCommit={(value) => { const size = positive(value); if (size !== null && size <= 20) { update({ size }); } }} />
        <Field label={t('ui.props.rotation')} value={text.rotation} type="number" step={45} suffix="°" onCommit={(value) => { const rotation = finite(value); if (rotation !== null) { update({ rotation }); } }} />
        <SelectField label={t('ui.props.layer')} value={text.layer} options={layerOptions} onChange={(value) => update({ layer: value as PcbLayerId })} />
      </Panel>
    );
  }

  return (
    <Panel title={t('ui.props.title')} testId="pcb-properties">
      <p className="nl-hint">{t(`ui.kind.${item.kind}`)}</p>
      <p className="nl-hint">{t('ui.props.deleteHint')}</p>
    </Panel>
  );
}
