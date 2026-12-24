/** The 3D view of the bench that is on the screen, for tools that take pictures of it. */
import type { Engine3DViewport } from '@notreda/core/src/integration/moduleApis';
import { createStore } from '@notreda/core/src/core/store/createStore';

export const benchView = createStore<{ view: Engine3DViewport | null }>({ view: null });
