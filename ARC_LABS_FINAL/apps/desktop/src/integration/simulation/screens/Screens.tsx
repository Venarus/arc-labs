import { ChevronDown, ChevronUp, Maximize2, MonitorSmartphone } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project, SimulationResult } from '@notreda/shared';
import { useStore, useT } from '../../../renderer/app/hooks';
import { resolveDefinition, setSelection, showSimulationPanel } from '../../../renderer/app/services';
import { libraryStore, uiStore } from '../../../renderer/app/stores';
import { IconButton } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import type { Quantities } from '../displays';
import { visualsStore } from '../visuals';
import { paintPicture, pictureSize } from './painter';
import { partPictures, pictureKey, type Picture } from './pictures';

/** One picture on a canvas of its own. It is painted again only when it looks different. */
export function ScreenCanvas({ picture, label }: { picture: Picture; label: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const { width, height } = pictureSize(picture);
  const key = pictureKey(picture);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context) paintPicture(context, width, height, picture);
    // `key` stands for the picture: the object is a new one with every step of a live run.
  }, [key, width, height]);
  return <canvas ref={canvas} className="nl-screen" width={width} height={height} role="img" aria-label={label} />;
}

/** The quantities of every part in a completed result, by component. */
export function statesOf(result: SimulationResult | null): Map<string, Quantities> {
  if (result?.status !== 'completed') return new Map();
  return new Map((result.componentStates ?? []).map((state) => [state.componentId, state.quantities]));
}

/** More cards than this would cover the bench; the panel shows all of them. */
const DOCKED = 4;

/** Instruments show their screen on the bench and have panels of their own. */
const docked = (picture: Picture): boolean => picture.kind !== 'content' || picture.content.kind === 'character-lcd';

/**
 * The displays of the running circuit, small, over the 3D view: what an OLED writes and which lamps of a
 * strip shine can be read without walking the camera up to the part.
 */
export function ScreenDock({ project, result }: { project: Project | null; result: SimulationResult | null }) {
  const { t, language } = useT();
  const visuals = useStore(visualsStore, (state) => state.visuals);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const selection = useStore(uiStore, (state) => state.selection);
  // The panel beside the view shows the same screens, only larger.
  const inPanel = useStore(uiStore, (state) => state.workspace === 'simulation' && state.simulationPanel === 'screens');
  const [folded, setFolded] = useState(false);
  const screens = useMemo(() => {
    if (!project || result?.status !== 'completed') return [];
    return partPictures(project, visuals, statesOf(result), (component) => resolveDefinition(component.definitionId)).filter(({ picture }) => docked(picture));
    // `definitions` is a dependency on purpose: `resolveDefinition` reads the library that just changed.
  }, [project, result, visuals, definitions]);
  if (screens.length === 0 || inPanel) return null;
  return (
    <section className="nl-screendock" aria-label={t('viewport.screens')} data-testid="screen-dock" data-count={screens.length}>
      <header>
        <MonitorSmartphone {...ICON} />
        <span>{t('viewport.screens')}</span>
        <IconButton label={t('viewport.screensOpen')} icon={<Maximize2 {...ICON} />} data-testid="screen-dock-open" onClick={() => showSimulationPanel('screens')} />
        <IconButton label={t(folded ? 'viewport.screensShow' : 'viewport.screensFold')} icon={folded ? <ChevronUp {...ICON} /> : <ChevronDown {...ICON} />} aria-expanded={!folded} data-testid="screen-dock-fold" onClick={() => setFolded(!folded)} />
      </header>
      {!folded && (
        <div className="nl-screendock__cards">
          {screens.slice(0, DOCKED).map(({ component, name, picture }) => (
            <button
              key={component.id}
              type="button"
              className="nl-screendock__card"
              data-testid={`screen-dock-${component.reference}`}
              data-kind={picture.kind}
              data-selected={selection?.kind === 'component' && selection.id === component.id}
              onClick={() => setSelection({ kind: 'component', id: component.id })}
            >
              <ScreenCanvas picture={picture} label={`${component.reference} — ${name[language] ?? name.tr}`} />
              <span>
                <b>{component.reference}</b> {name[language] ?? name.tr}
              </span>
            </button>
          ))}
          {screens.length > DOCKED && (
            <button type="button" className="nl-screendock__more" onClick={() => showSimulationPanel('screens')}>
              {t('viewport.screensMore', { count: screens.length - DOCKED })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
