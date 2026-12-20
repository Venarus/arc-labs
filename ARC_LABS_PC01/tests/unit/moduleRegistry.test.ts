import { describe, expect, it, vi } from 'vitest';
import { CAPABILITIES } from '../../src/integration/capabilities';
import { loadAdapters, moduleIdFromAdapterPath } from '../../src/integration/moduleLoader';
import { missingApiFunctions, ModuleRegistry } from '../../src/integration/moduleRegistry';
import type { ModuleContext, ModuleEvent, NotredaModule } from '../../src/integration/moduleTypes';
import { CONTRACT_VERSION, MODULE_IDS, type ModuleId } from '../../src/shared/contract/version';

/** Test doubles — they exist only in the test suite and are never shipped with the application. */
function simulationDouble(overrides: Partial<NotredaModule<'@notreda/simulation'>> = {}): NotredaModule<'@notreda/simulation'> {
  return {
    manifest: { id: '@notreda/simulation', version: '0.3.0', contractVersion: CONTRACT_VERSION, capabilities: [CAPABILITIES.simulationRun] },
    activate: () => ({
      getSupportedAnalyses: () => ['dc-operating-point'],
      start: () => ({ pause() {}, resume() {}, stop() {}, getState: () => 'running' }),
    }),
    ...overrides,
  };
}

function createRegistry(options: { timeout?: number } = {}): { registry: ModuleRegistry; events: ModuleEvent[]; contexts: ModuleId[] } {
  const events: ModuleEvent[] = [];
  const contexts: ModuleId[] = [];
  const registry = new ModuleRegistry({
    contractVersion: CONTRACT_VERSION,
    activationTimeoutMs: options.timeout ?? 500,
    createContext: (moduleId) => {
      contexts.push(moduleId);
      return { moduleId } as ModuleContext;
    },
    onEvent: (event) => events.push(event),
  });
  return { registry, events, contexts };
}

describe('module registry', () => {
  it('starts with all four modules unavailable', () => {
    const { registry } = createRegistry();
    expect(registry.list().map((record) => record.id)).toEqual([...MODULE_IDS]);
    expect(registry.list().every((record) => record.status === 'not-registered')).toBe(true);
    expect(registry.isActive('@notreda/simulation')).toBe(false);
    expect(registry.getApi('@notreda/engine3d')).toBeUndefined();
    expect(registry.hasCapability(CAPABILITIES.simulationRun)).toBe(false);
    expect(registry.call('@notreda/simulation', 'start', (api) => api.getSupportedAnalyses())).toEqual({ ok: false, error: 'Module @notreda/simulation is not active' });
  });

  it('registers, activates and exposes capabilities and the API', async () => {
    const { registry, events, contexts } = createRegistry();
    const listener = vi.fn();
    registry.subscribe(listener);
    const before = registry.list();
    expect(registry.register(simulationDouble())).toEqual({ ok: true, moduleId: '@notreda/simulation' });
    expect(registry.getRecord('@notreda/simulation')).toMatchObject({ status: 'registered', version: '0.3.0', capabilities: [] });
    expect(registry.hasCapability(CAPABILITIES.simulationRun)).toBe(false);
    const record = await registry.activate('@notreda/simulation');
    expect(record).toMatchObject({ status: 'active', capabilities: ['simulation.run'], errorCode: null, faultCount: 0 });
    expect(record.activationMs).toBeGreaterThanOrEqual(0);
    expect(contexts).toEqual(['@notreda/simulation']);
    expect(registry.hasCapability(CAPABILITIES.simulationRun)).toBe(true);
    expect(registry.getApi('@notreda/simulation')?.getSupportedAnalyses()).toEqual(['dc-operating-point']);
    expect(registry.list()).not.toBe(before);
    expect(registry.list()).toBe(registry.list());
    expect(listener).toHaveBeenCalled();
    expect(events.map((event) => event.type)).toEqual(['registered', 'activated']);
    expect(registry.list().filter((entry) => entry.status === 'not-registered')).toHaveLength(3);
  });

  it.each([
    ['a non-object', 'not a module', 'MANIFEST_INVALID'],
    ['a missing manifest', { activate: () => ({}) }, 'MANIFEST_INVALID'],
    ['an unknown module id', { manifest: { id: '@evil/module', version: '1.0.0', contractVersion: '1.0.0', capabilities: [] }, activate: () => ({}) }, 'UNKNOWN_MODULE'],
    ['a missing activate()', { manifest: { id: '@notreda/simulation', version: '1.0.0', contractVersion: '1.0.0', capabilities: [] } }, 'MANIFEST_INVALID'],
    ['an invalid version', simulationDouble({ manifest: { id: '@notreda/simulation', version: 'one', contractVersion: '1.0.0', capabilities: [] } }), 'MANIFEST_INVALID'],
    ['a newer contract', simulationDouble({ manifest: { id: '@notreda/simulation', version: '1.0.0', contractVersion: '1.4.0', capabilities: [] } }), 'CONTRACT_INCOMPATIBLE'],
    ['another major contract', simulationDouble({ manifest: { id: '@notreda/simulation', version: '1.0.0', contractVersion: '2.0.0', capabilities: [] } }), 'CONTRACT_INCOMPATIBLE'],
    ['a foreign capability', simulationDouble({ manifest: { id: '@notreda/simulation', version: '1.0.0', contractVersion: '1.0.0', capabilities: ['engine3d.viewport'] } }), 'CAPABILITY_NOT_ALLOWED'],
    ['malformed capabilities', simulationDouble({ manifest: { id: '@notreda/simulation', version: '1.0.0', contractVersion: '1.0.0', capabilities: [1, 2] as unknown as string[] } }), 'MANIFEST_INVALID'],
  ])('rejects %s', (_label, candidate, code) => {
    const { registry, events } = createRegistry();
    const result = registry.register(candidate);
    expect(result).toMatchObject({ ok: false, code });
    expect(events[0]).toMatchObject({ type: 'rejected', code });
    expect(registry.list().some((record) => record.status === 'active' || record.status === 'registered')).toBe(false);
  });

  it('shows incompatible modules as incompatible and never activates them', async () => {
    const { registry } = createRegistry();
    const activate = vi.fn(() => ({}) as never);
    registry.register(simulationDouble({ manifest: { id: '@notreda/simulation', version: '2.0.0', contractVersion: '2.0.0', capabilities: [] }, activate }));
    expect(registry.getRecord('@notreda/simulation')).toMatchObject({ status: 'incompatible', errorCode: 'CONTRACT_INCOMPATIBLE', version: '2.0.0' });
    await registry.activate('@notreda/simulation');
    expect(activate).not.toHaveBeenCalled();
    expect(registry.isActive('@notreda/simulation')).toBe(false);
  });

  it('refuses duplicate registration of a live module', async () => {
    const { registry } = createRegistry();
    await registry.registerAndActivate(simulationDouble());
    expect(registry.register(simulationDouble())).toMatchObject({ ok: false, code: 'ALREADY_REGISTERED' });
    expect(registry.isActive('@notreda/simulation')).toBe(true);
  });

  it('isolates a module whose activate() throws', async () => {
    const { registry, events } = createRegistry();
    registry.register(
      simulationDouble({
        activate: () => {
          throw new Error('solver exploded');
        },
      }),
    );
    const record = await registry.activate('@notreda/simulation');
    expect(record).toMatchObject({ status: 'failed', errorCode: 'ACTIVATION_FAILED', error: 'solver exploded', capabilities: [] });
    expect(registry.getApi('@notreda/simulation')).toBeUndefined();
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'ACTIVATION_FAILED' });
    // A fixed build can be registered afterwards without restarting the host.
    expect(registry.register(simulationDouble()).ok).toBe(true);
    expect((await registry.activate('@notreda/simulation')).status).toBe('active');
  });

  it('times out modules that never finish activating', async () => {
    const { registry } = createRegistry({ timeout: 30 });
    registry.register(simulationDouble({ activate: () => new Promise(() => undefined) }));
    const record = await registry.activate('@notreda/simulation');
    expect(record).toMatchObject({ status: 'failed', errorCode: 'ACTIVATION_TIMEOUT' });
  });

  it('rejects APIs that lack functions required by the declared capabilities', async () => {
    const { registry } = createRegistry();
    const deactivate = vi.fn();
    registry.register(simulationDouble({ activate: () => ({ getSupportedAnalyses: () => [] }) as never, deactivate }));
    const record = await registry.activate('@notreda/simulation');
    expect(record).toMatchObject({ status: 'failed', errorCode: 'API_INCOMPLETE' });
    expect(record.error).toContain('start');
    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(missingApiFunctions(['pcb.editor', 'schematic.editor', 'custom.capability'], { createPcbEditor() {} })).toEqual(['createSchematicEditor']);
    registry.register(simulationDouble({ activate: () => null as never }));
    expect((await registry.activate('@notreda/simulation')).errorCode).toBe('API_INCOMPLETE');
  });

  it('catches runtime faults of module calls and keeps the host alive', async () => {
    const { registry, events } = createRegistry();
    await registry.registerAndActivate(
      simulationDouble({
        activate: () => ({
          getSupportedAnalyses: () => {
            throw new Error('boom');
          },
          start: () => {
            throw new Error('no solver');
          },
        }),
      }),
    );
    const result = registry.call('@notreda/simulation', 'getSupportedAnalyses', (api) => api.getSupportedAnalyses());
    expect(result).toEqual({ ok: false, error: 'boom' });
    const asyncResult = await registry.callAsync('@notreda/simulation', 'start', async (api) => api.start({} as never, {} as never));
    expect(asyncResult).toEqual({ ok: false, error: 'no solver' });
    expect(registry.getRecord('@notreda/simulation')).toMatchObject({ status: 'active', faultCount: 2, errorCode: 'RUNTIME_FAULT' });
    expect(events.filter((event) => event.type === 'fault')).toHaveLength(2);
    expect(registry.call('@notreda/simulation', 'ok', () => 42)).toEqual({ ok: true, value: 42 });
  });

  it('deactivates, withdraws capabilities and tolerates failing deactivate()', async () => {
    const { registry, events } = createRegistry();
    await registry.registerAndActivate(
      simulationDouble({
        deactivate: () => {
          throw new Error('cleanup failed');
        },
      }),
    );
    const record = await registry.deactivate('@notreda/simulation');
    expect(record).toMatchObject({ status: 'deactivated', capabilities: [] });
    expect(registry.hasCapability(CAPABILITIES.simulationRun)).toBe(false);
    expect(registry.getApi('@notreda/simulation')).toBeUndefined();
    expect(events.map((event) => event.type)).toEqual(['registered', 'activated', 'fault', 'deactivated']);
    expect((await registry.activate('@notreda/simulation')).status).toBe('active');
    await registry.unregister('@notreda/simulation');
    expect(registry.getRecord('@notreda/simulation').status).toBe('not-registered');
  });

  it('survives failing subscribers and observers', async () => {
    const events: string[] = [];
    const registry = new ModuleRegistry({
      contractVersion: CONTRACT_VERSION,
      createContext: (moduleId) => ({ moduleId }) as ModuleContext,
      onEvent: (event) => {
        events.push(event.type);
        throw new Error('observer failure');
      },
    });
    registry.subscribe(() => {
      throw new Error('subscriber failure');
    });
    await expect(registry.registerAndActivate(simulationDouble())).resolves.toMatchObject({ ok: true });
    expect(registry.isActive('@notreda/simulation')).toBe(true);
    expect(events).toEqual(['registered', 'activated']);
  });
});

describe('adapter discovery', () => {
  it('maps adapter file names to module ids', () => {
    expect(moduleIdFromAdapterPath('./engine3d.adapter.ts')).toBe('@notreda/engine3d');
    expect(moduleIdFromAdapterPath('./components.adapter.tsx')).toBe('@notreda/components');
    expect(moduleIdFromAdapterPath('C:\\x\\pcb-schematic.adapter.js')).toBe('@notreda/pcb-schematic');
    expect(moduleIdFromAdapterPath('./simulation.adapter.ts')).toBe('@notreda/simulation');
    expect(moduleIdFromAdapterPath('./random.adapter.ts')).toBeUndefined();
    expect(moduleIdFromAdapterPath('./engine3d.ts')).toBeUndefined();
  });

  it('does nothing when no adapter exists (independent PC 1 build)', async () => {
    const { registry } = createRegistry();
    expect(await loadAdapters({}, registry)).toEqual([]);
    expect(registry.list().every((record) => record.status === 'not-registered')).toBe(true);
  });

  it('loads adapters lazily, in dependency order, and isolates failures', async () => {
    const { registry } = createRegistry();
    const order: string[] = [];
    const reports = await loadAdapters(
      {
        './simulation.adapter.ts': async () => {
          order.push('simulation');
          return { default: simulationDouble() };
        },
        './engine3d.adapter.ts': async () => {
          order.push('engine3d');
          throw new Error('Cannot find package @notreda/engine3d');
        },
        './components.adapter.ts': async () => {
          order.push('components');
          return {
            default: {
              manifest: { id: '@notreda/components', version: '1.0.0', contractVersion: CONTRACT_VERSION, capabilities: ['components.library'] },
              activate: () => ({ listDefinitions: () => [] }),
            },
          };
        },
        './notes.adapter.ts': async () => ({}),
      },
      registry,
    );
    expect(order).toEqual(['components', 'engine3d', 'simulation']);
    expect(registry.isActive('@notreda/components')).toBe(true);
    expect(registry.isActive('@notreda/simulation')).toBe(true);
    expect(registry.getRecord('@notreda/engine3d')).toMatchObject({ status: 'failed', errorCode: 'LOAD_FAILED' });
    expect(registry.getRecord('@notreda/pcb-schematic').status).toBe('not-registered');
    expect(reports.filter((report) => report.ok).map((report) => report.moduleId)).toEqual(['@notreda/components', '@notreda/simulation']);
    expect(reports.find((report) => report.path === './notes.adapter.ts')).toMatchObject({ ok: false, moduleId: null });
  });
});
