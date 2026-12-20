/**
 * Preload script: the only bridge between the sandboxed page and the main
 * process. It exposes two narrow, promise based functions and nothing else.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('notredaDesktop', {
  saveFile: (request) => ipcRenderer.invoke('notreda:save-file', request),
  saveFiles: (files) => ipcRenderer.invoke('notreda:save-files', files),
});
