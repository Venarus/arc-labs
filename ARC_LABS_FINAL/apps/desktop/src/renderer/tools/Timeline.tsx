import { ChevronLeft, ChevronRight, History, Play, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { displayFrame, frameAt, recorderStore } from '../../integration/simulation/recorder';
import { actions } from '../app/actions';
import { useStore, useT } from '../app/hooks';
import { simulationStore } from '../app/stores';
import { Button, IconButton } from '../ui/controls';
import { ICON_SMALL } from '../ui/icons';
import { useTexts } from './texts';

const TEXT = {
  open: ['Geri sar', 'Rewind'],
  openHint: ['Devreyi duraklatır ve az önceki anlara dönmenizi sağlar', 'Pauses the circuit and lets you go back to earlier moments'],
  title: ['Zaman çizgisi', 'Time line'],
  before: ['Bir önceki an', 'Previous moment'],
  after: ['Bir sonraki an', 'Next moment'],
  now: ['Şimdi', 'Now'],
  ago: ['{time} önce', '{time} ago'],
  go: ['Devam et', 'Continue'],
  close: ['Şimdiye dön', 'Back to now'],
} as const;

/** Shows a recorded moment everywhere: on the bench, on the sheet, in the instruments and in the debugger. */
export function showMoment(index: number | null): void {
  const { frames } = recorderStore.getState();
  const at = index === null ? frames.length - 1 : Math.min(frames.length - 1, Math.max(0, index));
  const frame = frames[at];
  if (!frame) return;
  recorderStore.setState({ cursor: index === null || at === frames.length - 1 ? null : at });
  displayFrame(frame);
  simulationStore.setState((state) => ({ results: [...state.results.slice(0, -1), frame.result] }));
}

/** The time line of a live run: pauses it and goes back through what the circuit did. */
export function Timeline() {
  const { locale } = useT();
  const say = useTexts(TEXT);
  const [open, setOpen] = useState(false);
  const status = useStore(simulationStore, (state) => state.status);
  const frames = useStore(recorderStore, (state) => state.frames);
  const cursor = useStore(recorderStore, (state) => state.cursor);
  const busy = status === 'running' || status === 'paused';
  const outdated = useStore(simulationStore, (state) => state.outdated);
  if (frames.length < 2 || outdated || (!busy && status !== 'stopped' && status !== 'completed')) return null;

  const seconds = (value: number): string => `${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;
  const first = frames[0]?.time ?? 0;
  const last = frames[frames.length - 1]?.time ?? 0;
  const at = cursor ?? frames.length - 1;
  const now = frames[at]?.time ?? last;

  if (!open || status === 'running') {
    return (
      <button
        type="button"
        className="nl-rewind"
        data-tip={say('openHint')}
        data-testid="timeline-open"
        onClick={() => {
          if (status === 'running') actions.pauseSimulation();
          setOpen(true);
        }}
      >
        <History {...ICON_SMALL} />
        {say('open')}
      </button>
    );
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showMoment(at + (event.key === 'ArrowLeft' ? -1 : 1));
  };
  return (
    <div className="nl-timeline" role="group" aria-label={say('title')} data-testid="timeline" data-time={now} data-frames={frames.length}>
      <IconButton label={say('before')} icon={<ChevronLeft {...ICON_SMALL} />} disabled={at === 0} data-testid="timeline-before" onClick={() => showMoment(at - 1)} />
      <input
        type="range"
        min={first}
        max={last}
        step="any"
        value={now}
        aria-label={say('title')}
        aria-valuetext={seconds(now)}
        data-testid="timeline-slider"
        onKeyDown={onKeyDown}
        onChange={(event) => showMoment(frameAt(frames, Number(event.currentTarget.value)))}
      />
      <IconButton label={say('after')} icon={<ChevronRight {...ICON_SMALL} />} disabled={at >= frames.length - 1} data-testid="timeline-after" onClick={() => showMoment(at + 1)} />
      <output>
        {seconds(now)}
        <small>{cursor === null ? say('now') : say('ago', { time: seconds(last - now) })}</small>
      </output>
      {status === 'paused' && (
        <Button
          variant="primary"
          icon={<Play {...ICON_SMALL} fill="currentColor" />}
          data-testid="timeline-go"
          onClick={() => {
            showMoment(null);
            setOpen(false);
            actions.startSimulation();
          }}
        >
          {say('go')}
        </Button>
      )}
      <IconButton
        label={say('close')}
        icon={<X {...ICON_SMALL} />}
        data-testid="timeline-close"
        onClick={() => {
          showMoment(null);
          setOpen(false);
        }}
      />
    </div>
  );
}
