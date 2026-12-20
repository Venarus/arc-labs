/**
 * Consumer smoke test – a minimal HOST application that uses the BUILT package
 * only through its public entry points ("@notreda/pcb-schematic", "/react",
 * "/workers/engine.worker", "/style.css"), exactly as PC 1 will.
 *
 * It is bundled with Vite and run in Electron by `npm run test:consumer`
 * (scripts/consumer-smoke.mjs). Nothing in this folder imports from /src.
 */
import '@notreda/pcb-schematic/style.css';
import { createPcbSchematicModule, type WorkerLike } from '@notreda/pcb-schematic';
import { mountPcb3DViewer, mountPcbEditor, mountSchematicEditor } from '@notreda/pcb-schematic/react';
// Vite turns the worker entry of the package into its own chunk.
import EngineWorker from '@notreda/pcb-schematic/workers/engine.worker?worker';
import exampleProject from '../../examples/ne555-oscillator/project.json';

export interface ConsumerResult {
  version: string;
  loaded: boolean;
  workers: boolean;
  drc: { errors: number; unrouted: number; checkedObjects: number };
  exportedFiles: number;
  exportStatus: string;
  schematicMounted: boolean;
  pcbMounted: boolean;
  canvases: number;
  turkishTitle: string;
  styleSheetApplied: boolean;
  viewer3d: boolean | null;
  viewerElement: 'canvas' | 'notice' | 'none';
  cleanAfterUnmount: boolean;
}

declare global {
  interface Window {
    __CONSUMER_RESULT__?: Promise<ConsumerResult>;
  }
}

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`Missing #${id}`);
  }
  return found;
};

const wait = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function run(): Promise<ConsumerResult> {
  const module = createPcbSchematicModule({
    mode: 'standalone',
    locale: 'tr',
    workerFactory: () => new EngineWorker() as unknown as WorkerLike,
  });
  const loaded = module.loadProject(exampleProject);
  const schematic = mountSchematicEditor(module, element('schematic'));
  const pcb = mountPcbEditor(module, element('pcb'));
  await wait(400);
  const drc = await module.runDrc().promise;
  const pack = await module.exportManufacturing({ creationDate: '2026-12-02T00:00:00Z' }).promise;
  const workspace = document.querySelector<HTMLElement>('[data-testid="schematic-workspace"]');

  // Marker request: everything the main process sees after it was fetched for the 3D viewer.
  await fetch('./index.html?marker=before-viewer', { cache: 'no-store' });
  const viewer = mountPcb3DViewer(module, element('viewer'));
  const deadline = Date.now() + 20_000;
  let viewerElement: ConsumerResult['viewerElement'] = 'none';
  while (Date.now() < deadline && viewerElement === 'none') {
    await wait(100);
    if (document.querySelector('#viewer [data-testid="viewer3d-host"] canvas')) {
      viewerElement = 'canvas';
    } else if (document.querySelector('#viewer [data-testid="webgl-unavailable"]')) {
      viewerElement = 'notice';
    }
  }
  const result: ConsumerResult = {
    version: module.version,
    loaded: loaded.ok,
    workers: module.getCapabilities().workers,
    drc: { errors: drc.errorCount, unrouted: drc.unroutedCount, checkedObjects: drc.checkedObjects },
    exportedFiles: pack.files.length,
    exportStatus: pack.report.status,
    schematicMounted: workspace !== null,
    pcbMounted: document.querySelector('[data-testid="pcb-workspace"]') !== null,
    canvases: document.querySelectorAll('#schematic canvas, #pcb canvas').length,
    turkishTitle: document.querySelector('#schematic [title="Bağlantı Oluştur (W)"], #schematic [title^="Bağlantı Oluştur"]')?.getAttribute('title') ?? '',
    // The stylesheet of the package lays the workspace out as a flex column.
    styleSheetApplied: workspace !== null && getComputedStyle(workspace).display === 'flex',
    viewer3d: module.getCapabilities().viewer3d,
    viewerElement,
    cleanAfterUnmount: false,
  };
  schematic.unmount();
  pcb.unmount();
  viewer.unmount();
  module.dispose();
  result.cleanAfterUnmount = ['schematic', 'pcb', 'viewer'].every((id) => element(id).innerHTML === '');
  return result;
}

window.__CONSUMER_RESULT__ = run();
