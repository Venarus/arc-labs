/** The assistant of the renderer: what the user typed last, the state of the language model and questions to it. */
import { ASSISTANT_PROBLEMS, type AssistantProblem, type AssistantQuestion, type AssistantSettings, type AssistantState } from '@notreda/core/src/shared/ipc';
import type { Result } from '@notreda/core/src/shared/result';
import type { Proposal } from '../../../integration/assistant/describe';
import type { Level } from '../../../integration/assistant/explain';
import { assembleCircuit } from '../../../integration/build/assemble';
import { projectController } from '../../app/projectController';
import { bridge, resolveDefinition } from '../../app/services';
import { appInfoStore } from '../../app/stores';
import { createStore } from '@notreda/core/src/core/store/createStore';

export interface Picture {
  /** For the page. */
  url: string;
  /** Base64 without a prefix, as the model gets it. */
  data: string;
  type: 'image/jpeg';
  name: string;
}

export interface Made {
  proposal: Proposal;
  /** Which tool it belongs to. */
  from: 'text' | 'photo';
  /** Without a network, by the rules of the application. */
  offline: boolean;
  /** The project that was opened from it. */
  projectId: string | null;
}

interface AssistantView {
  /** null until the main process has answered. */
  model: AssistantState | null;
  sentence: string;
  picture: Picture | null;
  made: Made | null;
  level: Level;
  /** Lines of a program that shall be explained; from the code panel. */
  lines: { board: string; from: number; to: number } | null;
}

export const assistantStore = createStore<AssistantView>({ model: null, sentence: '', picture: null, made: null, level: 'simple', lines: null });

/** Puts the offered circuit on the bench as a project of its own; false when the user keeps the open one. */
export async function buildMade(): Promise<boolean> {
  const { made } = assistantStore.getState();
  if (!made) return false;
  const { project } = assembleCircuit(made.proposal.plan, { appVersion: appInfoStore.getState().info?.version ?? '', resolve: resolveDefinition });
  if (!(await projectController.openDocument(project))) return false;
  assistantStore.setState({ made: { ...made, projectId: project.id } });
  return true;
}

export class ModelProblem extends Error {
  constructor(
    readonly problem: AssistantProblem,
    detail: string,
  ) {
    super(detail);
  }
}

const isProblem = (value: unknown): value is AssistantProblem => ASSISTANT_PROBLEMS.includes(value as AssistantProblem);

function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  const reason = result.error.details?.[0];
  if (isProblem(reason)) throw new ModelProblem(reason, result.error.message === reason ? '' : result.error.message);
  throw new ModelProblem('refused', result.error.message);
}

export async function loadModel(): Promise<void> {
  if (assistantStore.getState().model) return;
  const result = await bridge.assistant.state();
  if (result.ok) assistantStore.setState({ model: result.value });
}

export async function saveModel(settings: AssistantSettings): Promise<void> {
  assistantStore.setState({ model: unwrap(await bridge.assistant.save(settings)) });
}

export const modelNames = async (): Promise<string[]> => unwrap(await bridge.assistant.models());

export const askModel = async (question: AssistantQuestion): Promise<string> => unwrap(await bridge.assistant.ask(question));

export const stopModel = (): void => bridge.assistant.stop();

export const modelReady = (model: AssistantState | null): boolean => model !== null && model.enabled && model.model !== '' && (model.hasKey || model.provider === 'local' || model.provider === 'other');

const LONGEST_EDGE = 1568;

/** Photos of a phone are far larger than a model reads: scaled down, turned as the camera held it, as JPEG. */
export async function pictureOf(file: Blob, name: string): Promise<Picture> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, LONGEST_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.88);
    return { url, data: url.slice(url.indexOf(',') + 1), type: 'image/jpeg', name };
  } finally {
    bitmap.close();
  }
}
