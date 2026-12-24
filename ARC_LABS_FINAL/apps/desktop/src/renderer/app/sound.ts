/**
 * The buzzers and speakers of a running circuit, heard from the computer. The engine reports whether a part
 * sounds and at which frequency; a piezo is played as a thin square wave, a speaker rounder. Nothing sounds
 * while the circuit stands, is paused, or after the sound was switched off.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { Id } from '@notreda/shared';
import { soundsOf } from '../../integration/simulation/sounds';
import { visualsStore } from '../../integration/simulation/visuals';
import { resolveDefinition, session } from './services';
import { settingsStore, simulationStore } from './stores';

/** What is heard now: component id → frequency (Hz). */
export const soundStore = createStore<{ playing: Readonly<Record<Id, number>> }>({ playing: {} });

/** Loudness of one part; several together stay below the limit of the output. */
const LEVEL = 0.05;
const FADE_S = 0.012;

interface Voice {
  oscillator: OscillatorNode;
  gain: GainNode;
}

let context: AudioContext | null = null;
/** Everything that is heard passes here, so that a video can listen, too. */
let output: GainNode | null = null;
const voices = new Map<Id, Voice>();

export const isSpeaker = (componentId: Id): boolean => {
  const component = session.getDocument()?.components.find((entry) => entry.id === componentId);
  return component !== undefined && /speaker/.test(resolveDefinition(component.definitionId)?.id ?? '');
};

function sound(): { context: AudioContext; output: GainNode } {
  if (!context || !output) {
    context = new AudioContext();
    output = context.createGain();
    output.connect(context.destination);
  }
  return { context, output };
}

/** The sound of the circuit as a track of a recording; `stop` ends it. */
export function recordSound(): { track: MediaStreamTrack; stop(): void } | null {
  if (!settingsStore.getState().settings.ui.sound) return null;
  const { context: audio, output: source } = sound();
  const ear = audio.createMediaStreamDestination();
  source.connect(ear);
  const track = ear.stream.getAudioTracks()[0];
  return track ? { track, stop: () => source.disconnect(ear) } : null;
}

function silence(id: Id): void {
  const voice = voices.get(id);
  if (!voice || !context) return;
  voices.delete(id);
  voice.gain.gain.setTargetAtTime(0, context.currentTime, FADE_S);
  voice.oscillator.stop(context.currentTime + FADE_S * 8);
}

function play(id: Id, frequency: number): void {
  const { context, output } = sound();
  const now = context.currentTime;
  const voice = voices.get(id);
  if (voice) {
    voice.oscillator.frequency.setTargetAtTime(frequency, now, 0.004);
    return;
  }
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const filter = context.createBiquadFilter();
  const round = isSpeaker(id);
  oscillator.type = round ? 'triangle' : 'square';
  oscillator.frequency.value = frequency;
  // A piezo has no bass, a small speaker no treble.
  filter.type = round ? 'lowpass' : 'bandpass';
  filter.frequency.value = round ? 5000 : 3200;
  filter.Q.value = round ? 0.5 : 0.35;
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(round ? LEVEL * 2 : LEVEL, now, FADE_S);
  oscillator.connect(filter).connect(gain).connect(output);
  oscillator.start();
  voices.set(id, { oscillator, gain });
}

function update(): void {
  const on = settingsStore.getState().settings.ui.sound && simulationStore.getState().status === 'running';
  const playing = on ? soundsOf(visualsStore.getState().visuals) : {};
  for (const id of [...voices.keys()]) if (!(id in playing)) silence(id);
  for (const [id, frequency] of Object.entries(playing)) play(id, frequency);
  const before = soundStore.getState().playing;
  if (JSON.stringify(before) !== JSON.stringify(playing)) soundStore.setState({ playing });
}

/** Called once when the application starts. */
export function startSound(): void {
  visualsStore.subscribe(update);
  simulationStore.subscribe(update);
  settingsStore.subscribe(update);
}
