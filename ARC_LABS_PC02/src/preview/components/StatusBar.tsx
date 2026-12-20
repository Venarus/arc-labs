import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { EngineStats } from '../../engine/Engine3D';
import { useEngineText, useEngineValue } from '../../integration/react';
import type { HoverTarget, MessageLevel } from '../../interaction/types';
import type { Project } from '../../shared/contract';
import type { PreviewText } from '../previewText';
import type { PreviewWorkspace } from '../previewWorkspace';

export interface StatusMessage {
  level: MessageLevel;
  text: string;
}

export interface StatusBarProps {
  workspace: PreviewWorkspace;
  text: PreviewText;
  message: StatusMessage | null;
  visualTestActive: boolean;
}

function describeHover(project: Project, hover: HoverTarget, text: PreviewText, definitionName: (id: string) => string): string | null {
  if (!hover) {
    return null;
  }
  if (hover.kind === 'component') {
    const component = project.components.find((entry) => entry.id === hover.componentId);
    return component
      ? text('status.hover.component', { name: component.name, definition: definitionName(component.definitionId) })
      : null;
  }
  if (hover.kind === 'wire') {
    const wire = project.wires.find((entry) => entry.id === hover.wireId);
    if (!wire) {
      return null;
    }
    const end = (pin: typeof wire.start.pin): string => {
      if (!pin) {
        return '—';
      }
      const component = project.components.find((entry) => entry.id === pin.componentId);
      return `${component?.name ?? pin.componentId} · ${pin.pinId}`;
    };
    return text('status.hover.wire', { start: end(wire.start.pin), end: end(wire.end.pin) });
  }
  return null;
}

/**
 * The viewport renders on demand. With fewer frames than this during the last second it is
 * shown as idle; a frame rate is not stated for a handful of single redraws.
 */
const ACTIVE_FRAMES_THRESHOLD = 10;

/** Messages, hover information, renderer statistics and the simulation status. */
export function StatusBar({ workspace, text, message, visualTestActive }: StatusBarProps): ReactElement {
  const { engine } = workspace;
  const t = useEngineText(engine);
  const hover = useEngineValue(engine, ['hoverChange'], (current) => current.interaction.getHover());
  const tool = useEngineValue(engine, ['toolChange'], (current) => current.getTool());
  const simulation = useEngineValue(engine, ['simulationChange'], (current) => current.getSimulationStatus());
  const [stats, setStats] = useState<EngineStats | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setStats(engine.getStats()), 500);
    return () => window.clearInterval(timer);
  }, [engine]);

  const locale = engine.i18n.locale;
  const definitionName = (id: string): string => {
    const definition = engine.registry.get(id)?.definition;
    return definition ? (definition.names?.[locale] ?? definition.name) : id;
  };
  const hoverText = hover?.kind === 'pin' ? engine.getHoverLabel()?.text ?? null : describeHover(engine.getProject(), hover, text, definitionName);
  const render = stats?.render ?? null;

  let simulationText: string;
  if (!simulation.available) {
    simulationText = text('status.simulationOff');
  } else if (visualTestActive) {
    simulationText = text('status.visualTest');
  } else {
    simulationText = t('message.simulationActive', { source: simulation.source ?? '?' });
  }

  return (
    <footer className="preview-statusbar">
      <span className={`preview-status preview-status--${message?.level ?? 'info'}`} role="status" aria-live="polite">
        {message ? message.text : text('status.ready')}
      </span>
      <span className="preview-statusbar__hover">{hoverText ?? text('status.tool', { tool: t(`tool.${tool}`) })}</span>
      <span className="preview-statusbar__stats" title={text('status.fps.tip')}>
        {render && render.fps >= ACTIVE_FRAMES_THRESHOLD && render.frameTimeMs > 0
          ? text('status.fps', {
              // The pace of the frames that were drawn: 1000 ms / mean time between them.
              fps: Math.round(1000 / render.frameTimeMs),
              ms: render.frameTimeMs.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
              calls: render.drawCalls,
              triangles: render.triangles.toLocaleString(locale),
            })
          : text('status.idle', {
              calls: render?.drawCalls ?? 0,
              triangles: (render?.triangles ?? 0).toLocaleString(locale),
            })}
      </span>
      <span
        className={`preview-badge ${simulation.available ? 'preview-badge--warn' : 'preview-badge--off'}`}
        title={text('status.simulationOff.tip')}
      >
        {simulationText}
      </span>
    </footer>
  );
}
