/** Entry of the browser version: the same window as in the desktop application, over a bridge made of web interfaces. */
import { createWebBridge } from './bridge';

(window as { notreda?: unknown }).notreda = createWebBridge();
void import('../renderer/main');
