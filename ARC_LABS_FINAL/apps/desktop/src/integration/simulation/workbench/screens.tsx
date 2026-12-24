import { Lightbulb, Monitor, Play, Power, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { actions } from '../../../renderer/app/actions';
import { useStore } from '../../../renderer/app/hooks';
import { setSelection } from '../../../renderer/app/services';
import { simulationStore, uiStore } from '../../../renderer/app/stores';
import { Button, EmptyState } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import { partActivities, partPictures, type Activity, type PartActivity, type PartPicture } from '../screens/pictures';
import { ScreenCanvas, statesOf } from '../screens/Screens';
import { definitionOf, useProject, useRun, useTexts } from './environment';

type Texts = ReturnType<typeof useTexts>;

/** What a part does, as an icon and a few words. */
function describe(activity: Activity, { s, format }: Texts): { icon: ReactNode; text: string; on: boolean } {
  switch (activity.kind) {
    case 'light': {
      // The leakage current of a blocked LED gives a level nobody can see: that is a dark lamp.
      const percent = Math.round(activity.level * 100);
      return { icon: <Lightbulb {...ICON} />, text: percent === 0 ? s('lightOff') : `%${percent}`, on: percent > 0 };
    }
    case 'motor': {
      const speed = (activity.speed * 60) / (2 * Math.PI);
      const turning = Math.abs(speed) >= 0.5;
      return { icon: <RotateCw {...ICON} />, text: turning ? format(speed, 'dev/dk', 3) : s('motorStill'), on: turning };
    }
    case 'angle':
      return { icon: <RotateCw {...ICON} />, text: `${activity.degrees.toFixed(0)}°`, on: true };
    case 'relay':
      return { icon: <Power {...ICON} />, text: s(activity.energized ? 'relayOn' : 'relayOff'), on: activity.energized };
    case 'sound':
      return {
        icon: activity.active ? <Volume2 {...ICON} /> : <VolumeX {...ICON} />,
        text: activity.active ? (activity.frequency ? format(activity.frequency, 'Hz', 3) : s('soundOn')) : s('soundOff'),
        on: activity.active,
      };
  }
}

function useSelect(componentId: string): { selected: boolean; select(): void } {
  const selected = useStore(uiStore, (state) => state.selection?.kind === 'component' && state.selection.id === componentId);
  return { selected, select: () => setSelection({ kind: 'component', id: componentId }) };
}

function ScreenCard({ part }: { part: PartPicture }) {
  const { s, locale } = useTexts();
  const { selected, select } = useSelect(part.component.id);
  const name = part.name[locale] ?? part.name.tr;
  return (
    <button type="button" className="nl-screencard" data-kind={part.picture.kind} data-selected={selected} data-testid={`sim-screen-${part.component.reference}`} data-tip={s('showIn3d')} onClick={select}>
      <span className="nl-screencard__name">
        <b>{part.component.reference}</b> {name}
      </span>
      <ScreenCanvas picture={part.picture} label={`${part.component.reference} — ${name}`} />
    </button>
  );
}

function ActivityChip({ part }: { part: PartActivity }) {
  const texts = useTexts();
  const { selected, select } = useSelect(part.component.id);
  const { icon, text, on } = describe(part.activity, texts);
  const light = part.activity.kind === 'light' ? part.activity : null;
  // The dot shines in the colour of the light and as strongly as the part does.
  const style = light ? ({ '--lamp': light.color, '--lamp-level': Math.sqrt(Math.min(1, Math.max(0, light.level))) } as CSSProperties) : undefined;
  return (
    <button
      type="button"
      className="nl-activity"
      data-kind={part.activity.kind}
      data-on={on}
      data-selected={selected}
      data-testid={`sim-activity-${part.component.reference}`}
      data-tip={part.name[texts.locale] ?? part.name.tr}
      style={style}
      onClick={select}
    >
      <span className="nl-activity__icon">{icon}</span>
      <b>{part.component.reference}</b>
      <span>{text}</span>
    </button>
  );
}

/** What the lights, motors, relays and buzzers do, in one line, and under it every screen large enough to read. */
export function ScreensPanel() {
  const texts = useTexts();
  const { s } = texts;
  const project = useProject();
  const visuals = useRun((snapshot) => snapshot.visuals);
  const result = useRun((snapshot) => (snapshot.outdated ? null : snapshot.result));
  const status = useStore(simulationStore, (state) => state.status);
  const shown = useMemo(() => {
    if (!project || result?.status !== 'completed') return null;
    const states = statesOf(result);
    return { pictures: partPictures(project, visuals, states, definitionOf), activities: partActivities(project, states, definitionOf) };
  }, [project, result, visuals]);

  if (!shown) {
    return (
      <EmptyState
        icon={<Monitor size={26} strokeWidth={1.3} />}
        title={s('screensWaiting')}
        text={s('screensHint')}
        action={
          <Button variant="primary" icon={<Play {...ICON} />} disabled={status === 'running' || status === 'unavailable'} data-testid="sim-screens-run" onClick={actions.startSimulation}>
            {s('run')}
          </Button>
        }
      />
    );
  }
  if (shown.pictures.length === 0 && shown.activities.length === 0) {
    return <EmptyState icon={<Monitor size={26} strokeWidth={1.3} />} title={s('noScreens')} text={s('screensHint')} />;
  }
  return (
    <div className="nl-screens" data-testid="sim-screens">
      {shown.activities.length > 0 && (
        <section className="nl-screens__activities">
          <h3>{s('activityTitle')}</h3>
          <div>
            {shown.activities.map((part) => (
              <ActivityChip key={part.component.id} part={part} />
            ))}
          </div>
        </section>
      )}
      {shown.pictures.length > 0 && (
        <div className="nl-screens__grid">
          {shown.pictures.map((part) => (
            <ScreenCard key={part.component.id} part={part} />
          ))}
        </div>
      )}
    </div>
  );
}
