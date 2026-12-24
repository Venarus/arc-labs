/** Sharing a circuit: links with the whole circuit in them, the gallery, and the clipboard. */
import { createStore } from '@notreda/core/src/core/store/createStore';
import { codeIn, packProject, unpackProject } from '@notreda/core/src/core/project/shareCode';
import { SHARING_PROBLEMS, type GalleryEntry, type SharingProblem } from '@notreda/core/src/shared/ipc';
import { toErrorInfo, type Result } from '@notreda/core/src/shared/result';
import { projectController } from '../../app/projectController';
import { bridge, libraryResolver, session, showError } from '../../app/services';
import { libraryStore, uiStore } from '../../app/stores';

export class SharingTrouble extends Error {
  constructor(readonly problem: SharingProblem) {
    super(problem);
  }
}

export function unwrapShared<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  const reason = result.error.details?.[0] as SharingProblem;
  throw new SharingTrouble(SHARING_PROBLEMS.includes(reason) ? reason : 'refused');
}

/** The open project as a code; null when none is open. */
export async function currentCode(): Promise<string | null> {
  const project = session.getDocument();
  return project ? packProject(project, libraryResolver) : null;
}

/** Copying needs no permission this way, and works in the desktop window as in a browser. */
export function copyText(text: string): boolean {
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  const before = document.activeElement as HTMLElement | null;
  document.body.append(field);
  field.select();
  const done = document.execCommand('copy');
  field.remove();
  before?.focus?.();
  return done;
}

/** Waits until the parts of a shared circuit can be looked up: a link may open the application itself. */
async function libraryThere(): Promise<void> {
  for (let waited = 0; waited < 300 && !libraryStore.getState().available; waited += 1) await new Promise((done) => setTimeout(done, 50));
}

/** Opens a code as a project of its own. Parts of the large library arrive a moment after the first ones. */
export async function openCode(code: string): Promise<boolean> {
  await libraryThere();
  for (let attempt = 0; ; attempt += 1) {
    try {
      const { project } = await unpackProject(code, libraryResolver);
      const known = new Set((project.definitions ?? []).map((definition) => definition.id));
      const missing = project.components.some((component) => !known.has(component.definitionId));
      if (missing && attempt < 40) {
        await new Promise((done) => setTimeout(done, 250));
        continue;
      }
      if (!(await projectController.openDocument(project))) return false;
      // What was looked for is on the bench now.
      uiStore.setState({ benchCard: null });
      return true;
    } catch (error) {
      showError(toErrorInfo(error), 'share');
      return false;
    }
  }
}

export const readLink = (text: string): string | null => codeIn(text);

/** Links that open the application, or the page of the browser version. */
export function startSharing(): void {
  bridge.app.onSharedCircuit((code) => void openCode(code));
}

/* ------------------------------------------------------------------ */
/* Gallery                                                             */
/* ------------------------------------------------------------------ */

export const galleryStore = createStore<{ entries: readonly GalleryEntry[] | null; busy: boolean; problem: SharingProblem | null }>({ entries: null, busy: false, problem: null });

export async function loadGallery(): Promise<void> {
  if (galleryStore.getState().busy) return;
  galleryStore.setState({ busy: true, problem: null });
  try {
    galleryStore.setState({ entries: unwrapShared(await bridge.gallery.list()) });
  } catch (error) {
    galleryStore.setState({ problem: error instanceof SharingTrouble ? error.problem : 'refused' });
  } finally {
    galleryStore.setState({ busy: false });
  }
}
