/**
 * Preload script (sandboxed, context-isolated). It exposes the narrow,
 * typed `window.notreda` bridge and nothing else: no `ipcRenderer`, no
 * Node.js globals and no channel names reach the page.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, IPC_EVENTS, type BoardWebRequest, type CollabEvent, type NotredaBridge, type SerialChoice, type Unsubscribe } from '@notreda/core/src/shared/ipc';

const invoke = <T>(channel: string, payload?: unknown): Promise<T> => ipcRenderer.invoke(channel, payload) as Promise<T>;

function subscribe<T>(channel: string, listener: (value: T) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const bridge: NotredaBridge = {
  app: {
    getInfo: () => invoke(IPC_CHANNELS.appGetInfo),
    getMetrics: () => invoke(IPC_CHANNELS.appGetMetrics),
    reportReady: (report) => ipcRenderer.send(IPC_CHANNELS.appRendererReady, report),
    setDocumentState: (state) => ipcRenderer.send(IPC_CHANNELS.appSetDocumentState, state),
    confirmClose: () => ipcRenderer.send(IPC_CHANNELS.appConfirmClose),
    quit: () => ipcRenderer.send(IPC_CHANNELS.appQuit),
    searchShop: (shop, query) => invoke(IPC_CHANNELS.appSearchShop, { shop, query }),
    onBoardWebRequest: (listener) => subscribe<BoardWebRequest>(IPC_EVENTS.boardWebRequest, listener),
    answerBoardWeb: (answer) => ipcRenderer.send(IPC_CHANNELS.boardWebAnswer, answer),
    onCloseRequested: (listener) => subscribe<void>(IPC_EVENTS.closeRequested, () => listener()),
    onOpenFileRequested: (listener) => subscribe<string>(IPC_EVENTS.openFileRequested, listener),
    onSharedCircuit: (listener) => subscribe<string>(IPC_EVENTS.sharedCircuit, listener),
    openGallerySubmission: (url) => invoke(IPC_CHANNELS.gallerySubmit, url),
  },
  window: {
    setFullScreen: (fullScreen) => invoke(IPC_CHANNELS.windowSetFullScreen, fullScreen),
    onFullScreenChanged: (listener) => subscribe<boolean>(IPC_EVENTS.fullScreenChanged, listener),
  },
  project: {
    open: () => invoke(IPC_CHANNELS.projectOpen),
    openRecent: (recentId) => invoke(IPC_CHANNELS.projectOpenRecent, recentId),
    openPending: (token) => invoke(IPC_CHANNELS.projectOpenPending, token),
    save: (request) => invoke(IPC_CHANNELS.projectSave, request),
    release: (handle) => ipcRenderer.send(IPC_CHANNELS.projectRelease, handle),
    importFile: (extensions) => invoke(IPC_CHANNELS.projectImport, extensions),
    readForCompare: () => invoke(IPC_CHANNELS.projectCompareRead),
    exportFile: (request) => invoke(IPC_CHANNELS.projectExport, request),
  },
  gallery: {
    list: () => invoke(IPC_CHANNELS.galleryList),
  },
  collab: {
    open: () => invoke(IPC_CHANNELS.collabOpen),
    join: (address, code) => invoke(IPC_CHANNELS.collabJoin, { address, code }),
    send: (text, to, except) => ipcRenderer.send(IPC_CHANNELS.collabSend, { text, to: to ?? null, except: except ?? null }),
    leave: () => ipcRenderer.send(IPC_CHANNELS.collabLeave),
    onEvent: (listener) => subscribe<CollabEvent>(IPC_EVENTS.collab, listener),
  },
  board: {
    tools: () => invoke(IPC_CHANNELS.boardTools),
    build: (request) => invoke(IPC_CHANNELS.boardBuild, request),
    install: (kind, name) => invoke(IPC_CHANNELS.boardInstall, { kind, name }),
    stop: () => ipcRenderer.send(IPC_CHANNELS.boardStop),
    onOutput: (listener) => subscribe<string>(IPC_EVENTS.boardOutput, listener),
    onPorts: (listener) => subscribe<SerialChoice[]>(IPC_EVENTS.serialPorts, listener),
    choosePort: (id) => ipcRenderer.send(IPC_CHANNELS.boardChoosePort, id),
  },
  assistant: {
    state: () => invoke(IPC_CHANNELS.assistantState),
    save: (settings) => invoke(IPC_CHANNELS.assistantSave, settings),
    models: () => invoke(IPC_CHANNELS.assistantModels),
    ask: (question) => invoke(IPC_CHANNELS.assistantAsk, question),
    stop: () => ipcRenderer.send(IPC_CHANNELS.assistantStop),
  },
  drawing: {
    exportPdf: (request) => invoke(IPC_CHANNELS.drawingExportPdf, request),
  },
  history: {
    list: (projectId) => invoke(IPC_CHANNELS.historyList, projectId),
    append: (projectId, run) => invoke(IPC_CHANNELS.historyAppend, { projectId, run }),
    clear: (projectId) => invoke(IPC_CHANNELS.historyClear, projectId),
  },
  recent: {
    list: () => invoke(IPC_CHANNELS.recentList),
    remove: (recentId) => invoke(IPC_CHANNELS.recentRemove, recentId),
    clear: () => invoke(IPC_CHANNELS.recentClear),
  },
  recovery: {
    list: () => invoke(IPC_CHANNELS.recoveryList),
    write: (request) => invoke(IPC_CHANNELS.recoveryWrite, request),
    read: (id) => invoke(IPC_CHANNELS.recoveryRead, id),
    discard: (id) => invoke(IPC_CHANNELS.recoveryDiscard, id),
  },
  settings: {
    get: () => invoke(IPC_CHANNELS.settingsGet),
    update: (patch) => invoke(IPC_CHANNELS.settingsUpdate, patch),
    reset: () => invoke(IPC_CHANNELS.settingsReset),
  },
  samples: {
    list: () => invoke(IPC_CHANNELS.samplesList),
    open: (id) => invoke(IPC_CHANNELS.samplesOpen, id),
  },
  circuits: {
    index: () => invoke(IPC_CHANNELS.circuitsIndex),
    open: (id) => invoke(IPC_CHANNELS.circuitsOpen, id),
  },
  log: {
    write: (entry) => ipcRenderer.send(IPC_CHANNELS.logWrite, entry),
    openFolder: () => invoke(IPC_CHANNELS.logOpenFolder),
  },
  licenses: {
    get: () => invoke(IPC_CHANNELS.licensesGet),
  },
};

contextBridge.exposeInMainWorld('notreda', bridge);
