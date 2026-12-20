/**
 * Standalone development application of @notreda/pcb-schematic.
 * It is NOT the NOTREDA Labs main application: only a thin Turkish shell that
 * hosts the five reusable workspaces so the module can be run and tested alone.
 */
import { createRoot } from 'react-dom/client';
import { createPcbSchematicModule } from '../integration/module';
import type { WorkerLike } from '../workers/client';
import { App } from './App';
import '../ui/notreda-eda.css';
import './preview.css';

const module = createPcbSchematicModule({
  mode: 'standalone',
  locale: 'tr',
  workerFactory: () => new Worker(new URL('../workers/engine.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element');
}
createRoot(container).render(<App module={module} />);
window.addEventListener('beforeunload', () => module.dispose());
