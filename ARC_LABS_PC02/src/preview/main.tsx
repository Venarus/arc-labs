import { createRoot } from 'react-dom/client';
import { App } from './App';
// Hosts import "@notreda/engine3d/style.css"; the preview takes the same file from source.
import '../integration/react/engine3d.css';
import './preview.css';

/**
 * Entry point of the standalone engineering preview of @notreda/engine3d.
 * This shell exists only to build, demonstrate and test the engine without the other
 * NOTREDA Labs modules. It is not exported by the package.
 */
const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element');
}
createRoot(container).render(<App />);
