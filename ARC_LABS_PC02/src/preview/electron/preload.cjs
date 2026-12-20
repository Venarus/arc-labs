// Preload script of the standalone preview (sandboxed, CommonJS).
// Exposes exactly two file dialog functions to the page and nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('notredaPreview', {
  /**
   * @param {string} json
   * @param {string} suggestedName
   * @returns {Promise<{ saved: boolean, name?: string }>}
   */
  saveProject: (json, suggestedName) => ipcRenderer.invoke('notreda-preview:save-project', String(json), String(suggestedName)),
  /** @returns {Promise<{ opened: boolean, name?: string, text?: string }>} */
  openProject: () => ipcRenderer.invoke('notreda-preview:open-project'),
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
});
