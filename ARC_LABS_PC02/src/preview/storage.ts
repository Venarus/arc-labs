/**
 * Opening and saving project files in the standalone preview.
 *
 * Inside the Electron shell the preload script exposes `window.notredaPreview`, which shows
 * native file dialogs in the main process. In a plain browser (vite dev server) the same
 * functions fall back to a download link and a file input. Nothing is ever sent anywhere.
 */

export interface PreviewBridge {
  saveProject(json: string, suggestedName: string): Promise<{ saved: boolean; name?: string }>;
  openProject(): Promise<{ opened: boolean; name?: string; text?: string }>;
  readonly versions?: { electron?: string; chrome?: string; node?: string };
}

declare global {
  interface Window {
    notredaPreview?: PreviewBridge;
  }
}

const MAX_FILE_BYTES = 64 * 1024 * 1024;

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 80);
  return `${cleaned.length > 0 ? cleaned : 'notreda-proje'}.notreda.json`;
}

export async function saveProjectFile(json: string, projectName: string): Promise<{ saved: boolean; name?: string }> {
  const fileName = safeFileName(projectName);
  if (window.notredaPreview) {
    return window.notredaPreview.saveProject(json, fileName);
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, name: fileName };
}

export async function openProjectFile(): Promise<{ opened: boolean; name?: string; text?: string }> {
  if (window.notredaPreview) {
    return window.notredaPreview.openProject();
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file || file.size > MAX_FILE_BYTES) {
        resolve({ opened: false });
        return;
      }
      file
        .text()
        .then((text) => resolve({ opened: true, name: file.name, text }))
        .catch(() => resolve({ opened: false }));
    });
    input.addEventListener('cancel', () => resolve({ opened: false }));
    input.click();
  });
}
