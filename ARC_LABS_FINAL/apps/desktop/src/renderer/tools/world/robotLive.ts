/**
 * The car on its track while the circuit runs: every state of the engine moves it, and what its sensors see
 * goes back into the circuit. What is drawn lies between the last two states, so that it moves smoothly.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import { carAt, drive, floorSpeed, robotParts, sense, type CarState, type RobotParts } from '../../../integration/robot/robot';
import { trackById, type Track } from '../../../integration/robot/track';
import { companionStore, type Companion } from '../../../integration/simulation/companion';
import { resolveDefinition, session } from '../../app/services';

export interface RobotState {
  track: Track;
  car: CarState;
  /** The wheels are the other way round: the second motor is the left one. */
  swap: boolean;
  parts: RobotParts | null;
}

export const robotStore = createStore<RobotState>({ track: trackById('oval'), car: carAt(trackById('oval')), swap: false, parts: null });

/** The last two states with the moment they arrived (ms), for the picture in between. */
export const motion: { from: CarState; to: CarState; at: number; span: number } = { from: robotStore.getState().car, to: robotStore.getState().car, at: 0, span: 1 };

/** Places the car has been at, for its trace on the floor. */
export const trail: { x: number; y: number }[] = [];
const TRAIL = 1500;

function place(car: CarState, jump: boolean): void {
  const now = performance.now();
  motion.from = jump ? car : motion.to;
  motion.to = car;
  motion.span = jump ? 1 : Math.min(200, Math.max(8, now - motion.at));
  motion.at = now;
  if (jump) trail.length = 0;
  const last = trail[trail.length - 1];
  if (!last || Math.hypot(last.x - car.x, last.y - car.y) > 6) trail.push({ x: car.x, y: car.y });
  if (trail.length > TRAIL) trail.shift();
}

function readParts(): RobotParts | null {
  const parts = robotParts(session.getDocument(), resolveDefinition, robotStore.getState().swap);
  robotStore.setState({ parts });
  return parts;
}

export function resetCar(): void {
  const { track } = robotStore.getState();
  const car = carAt(track);
  robotStore.setState({ car });
  place(car, true);
}

/** Puts the car on another track, or turns its wheels around; a running circuit starts again with it. */
export function setRobot(change: { track?: Track; swap?: boolean }): void {
  robotStore.setState(change);
  readParts();
  resetCar();
  companionStore.setState({ run: companionStore.getState().run + 1 });
}

const companion: Companion = {
  // In this time a fast car moves by the width of the tape at most.
  intervalMs: 24,
  begin() {
    const parts = readParts();
    resetCar();
    const { track, car } = robotStore.getState();
    return parts ? sense(track, car, parts) : [];
  },
  advance(components, time) {
    const { track, car, parts } = robotStore.getState();
    const step = time - car.time;
    if (!parts || !(step > 0)) return [];
    const speed = (componentId: string, gear: number): number => floorSpeed(components[componentId]?.visual?.motorSpeed ?? 0, gear);
    const next = drive(track, car, speed(parts.left.componentId, parts.left.gear), speed(parts.right.componentId, parts.right.gear), step);
    robotStore.setState({ car: next });
    place(next, false);
    return sense(track, next, parts);
  },
};

/** The track is on the screen: the car follows the circuit from now on. */
export function joinTrack(): () => void {
  readParts();
  resetCar();
  companionStore.setState({ companion });
  const stop = session.subscribe(() => {
    const parts = robotParts(session.getDocument(), resolveDefinition, robotStore.getState().swap);
    if (JSON.stringify(parts) !== JSON.stringify(robotStore.getState().parts)) robotStore.setState({ parts });
  });
  return () => {
    stop();
    companionStore.setState({ companion: null });
  };
}
