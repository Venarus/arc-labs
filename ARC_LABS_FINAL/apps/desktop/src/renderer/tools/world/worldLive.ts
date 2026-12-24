/**
 * Keeps the parts in step with their surroundings: whenever a thing or a sensor moves, the sensors get the
 * values they measure there. These follow from the project, so they are no undo steps of their own.
 */
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { Id, Project } from '@notreda/shared';
import type { BenchProp, BenchPropHandlers } from '@notreda/core/src/integration/moduleApis';
import { dispatchSafely } from '../../app/actions';
import { resolveDefinition, session } from '../../app/services';
import { changedReadings, daylightAt, MAX_LIFT, measure, placeFor, PROPS, readWorld, worldValue, WORLD_EXTENSION_KEY, type PropKind, type Reading, type World, type WorldProp } from '../../../integration/world/world';

/** The thing that is chosen in the card and marked on the bench. */
export const worldStore = createStore<{ selected: Id | null }>({ selected: null });

/** How long something counts as moving after it was let go. */
const MOTION_MS = 2500;
const DRAG_MS = 50;
const moving = new Map<Id, number>();
let motionTimer: ReturnType<typeof setTimeout> | null = null;

const parameterCommands = (readings: readonly Reading[]): ProjectCommand[] =>
  changedReadings(readings).map(({ sensor, value }) => ({ type: 'component/set-parameter', componentId: sensor.component.id, parameterId: sensor.parameterId, value }));

const readings = (project: Project, world: World): Reading[] => measure(project, world, resolveDefinition, new Set(moving.keys()));

/** Writes into the parts what they measure now. */
function follow(): void {
  const project = session.getDocument();
  const world = readWorld(project);
  if (!project || !world.active) return;
  const commands = parameterCommands(readings(project, world));
  if (commands.length > 0) dispatchSafely(() => session.dispatch({ type: 'batch', label: 'world/measure', commands }, { derived: true }));
}

/** Changes the surroundings; the sensors take the new values in the same step. */
export function changeWorld(change: (world: World) => World, options: { coalesceKey?: string } = {}): void {
  const project = session.getDocument();
  if (!project) return;
  const next = change(readWorld(project));
  const commands: ProjectCommand[] = [{ type: 'extensions/set', key: WORLD_EXTENSION_KEY, value: worldValue(next) as never }];
  if (next.active) commands.push(...parameterCommands(readings(project, next)));
  dispatchSafely(() => session.dispatch({ type: 'batch', label: 'world/change', commands }, { label: 'world/change', ...(options.coalesceKey ? { coalesceKey: `world:${options.coalesceKey}` } : {}) }));
}

export const changeProp = (id: Id, change: Partial<Omit<WorldProp, 'id' | 'kind'>>, coalesceKey?: string): void =>
  changeWorld((world) => ({ ...world, props: world.props.map((prop) => (prop.id === id ? { ...prop, ...change } : prop)) }), coalesceKey ? { coalesceKey: `${coalesceKey}:${id}` } : {});

export function addProp(kind: PropKind): void {
  const project = session.getDocument();
  if (!project) return;
  const id = `${kind}-${Date.now().toString(36)}`;
  changeWorld((world) => ({ ...world, active: true, props: [...world.props, { id, kind, ...placeFor(kind, project, world), power: PROPS[kind].power?.start ?? 0 }] }));
  worldStore.setState({ selected: id });
}

export function removeProp(id: Id): void {
  changeWorld((world) => ({ ...world, props: world.props.filter((prop) => prop.id !== id) }));
  if (worldStore.getState().selected === id) worldStore.setState({ selected: null });
}

function noteMotion(id: Id): void {
  moving.set(id, Date.now());
  if (motionTimer) clearTimeout(motionTimer);
  motionTimer = setTimeout(() => {
    moving.clear();
    motionTimer = null;
    follow();
  }, MOTION_MS);
}

let pending: { id: Id; position: { x: number; y: number; z: number } } | null = null;
let dragTimer: ReturnType<typeof setTimeout> | null = null;

function storeDrag(): void {
  if (dragTimer) clearTimeout(dragTimer);
  dragTimer = null;
  if (!pending) return;
  const { id, position } = pending;
  pending = null;
  const y = Math.min(MAX_LIFT, Math.max(0, position.y));
  changeProp(id, { x: position.x, y, z: position.z }, 'move');
}

/** What the 3D view does when the user takes hold of a thing. */
export const propHandlers: BenchPropHandlers = {
  select: (selected) => worldStore.setState({ selected }),
  move: (id, position, done) => {
    noteMotion(id);
    pending = { id, position };
    if (done) storeDrag();
    else dragTimer ??= setTimeout(storeDrag, DRAG_MS);
  },
};

const strengthOf = (prop: WorldProp): number => (PROPS[prop.kind].power ? prop.power / 100 : 1);

/** The things as the 3D view takes them, and the brightness of the room. */
export function surroundingsOf(project: Project | null, selected: Id | null): { props: BenchProp[]; daylight: number } {
  const world = readWorld(project);
  if (!world.active) return { props: [], daylight: 1 };
  return {
    props: world.props.map((prop) => ({ id: prop.id, kind: prop.kind, position: { x: prop.x, y: prop.y, z: prop.z }, strength: strengthOf(prop), ...(prop.id === selected ? { selected: true } : {}) })),
    daylight: daylightAt(world.light),
  };
}

/** Called once when the application starts. */
export function startWorld(): void {
  let seen: Pick<Project, 'components' | 'extensions'> | null = null;
  session.subscribe(() => {
    const document = session.getDocument();
    if (!document || (seen && seen.components === document.components && seen.extensions === document.extensions)) return;
    seen = document;
    follow();
  });
}
