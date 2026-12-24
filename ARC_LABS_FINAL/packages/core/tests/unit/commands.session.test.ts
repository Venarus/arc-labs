import { describe, expect, it, vi } from 'vitest';
import { applyCommand, type ProjectCommand } from '../../src/core/project/commands';
import { createComponentInstance } from '../../src/core/project/factory';
import { ProjectSession } from '../../src/core/project/projectSession';
import { validateProjectDocument } from '../../src/core/validation/projectValidator';
import { AppError } from '../../src/shared/result';
import { exampleProject, pin, projectWithParts, twoPinDefinition } from './helpers';

describe('project commands', () => {
  it('never mutates the input document', () => {
    const project = exampleProject();
    const frozen = JSON.stringify(project);
    const commands: ProjectCommand[] = [
      { type: 'project/rename', name: 'Yeni ad' },
      { type: 'component/set-parameter', componentId: 'cmp_r1', parameterId: 'resistance', value: 470 },
      { type: 'component/set-transform', componentId: 'cmp_r1', transform: { position: { x: 5, y: 0, z: 2.54 }, rotation: { x: 0, y: 90, z: 0 } } },
      { type: 'component/update', componentId: 'cmp_d1', patch: { reference: 'LED1', label: 'Durum' } },
      { type: 'net/update', netId: 'net_led', patch: { name: 'LED_A', class: 'signal' } },
      { type: 'wire/update', wireId: 'wire_1', patch: { color: '#112233', kind: 'logical' } },
      { type: 'connectivity/remove-wire', wireId: 'wire_2' },
      { type: 'component/remove', componentId: 'cmp_v1' },
      { type: 'project/update-settings', grid: { size: 1.27 } },
      { type: 'extensions/set', key: '@notreda/engine3d', value: { camera: 'top' } },
    ];
    let current = project;
    for (const command of commands) {
      current = applyCommand(current, command);
      expect(validateProjectDocument(JSON.parse(JSON.stringify(current))).schemaIssues, command.type).toEqual([]);
    }
    expect(JSON.stringify(project)).toBe(frozen);
    expect(current.name).toBe('Yeni ad');
    expect(current.components.map((component) => component.reference)).toEqual(['R1', 'LED1']);
    expect(current.settings.grid.size).toBe(1.27);
    expect(current.extensions).toEqual({ '@notreda/engine3d': { camera: 'top' } });
  });

  it('returns the same reference for no-op commands', () => {
    const project = exampleProject();
    expect(applyCommand(project, { type: 'project/rename', name: project.name })).toBe(project);
    const unchanged = applyCommand(project, { type: 'component/set-parameter', componentId: 'cmp_r1', parameterId: 'resistance', value: 330 });
    expect(unchanged.components[1]).toBe(project.components[1]);
  });

  it('stores module data on a component instance and removes it again', () => {
    const project = exampleProject();
    const key = '@notreda/pcb-schematic';
    const stored = applyCommand(project, { type: 'component/set-extension', componentId: 'cmp_r1', key, value: { footprintId: 'r_axial_p10.16' } });
    const resistor = stored.components.find((component) => component.id === 'cmp_r1');
    expect(resistor?.extensions).toEqual({ [key]: { footprintId: 'r_axial_p10.16' } });
    expect(validateProjectDocument(JSON.parse(JSON.stringify(stored))).schemaIssues).toEqual([]);
    // The other components and the input document are untouched.
    project.components.forEach((component, index) => {
      if (component.id !== 'cmp_r1') expect(stored.components[index]).toBe(component);
    });
    expect(project.components.find((component) => component.id === 'cmp_r1')?.extensions).toBeUndefined();

    const removed = applyCommand(stored, { type: 'component/set-extension', componentId: 'cmp_r1', key, value: undefined });
    expect(removed.components.find((component) => component.id === 'cmp_r1')).not.toHaveProperty('extensions');
    // Removing a key that is not there changes nothing.
    expect(applyCommand(removed, { type: 'component/set-extension', componentId: 'cmp_r1', key, value: undefined })).toBe(removed);
    expect(() => applyCommand(project, { type: 'component/set-extension', componentId: 'cmp_r1', key: 'not a key', value: 1 })).toThrow(/extension key/);
    expect(() => applyCommand(project, { type: 'component/set-extension', componentId: 'missing', key, value: 1 })).toThrow(/Unknown component/);
  });

  it('validates parameters against the component definition', () => {
    const project = exampleProject();
    const set = (parameterId: string, value: number | string | boolean): unknown =>
      applyCommand(project, { type: 'component/set-parameter', componentId: 'cmp_d1', parameterId, value });
    expect(() => set('forwardVoltage', 'two')).toThrow(/expects a number/);
    expect(() => set('forwardVoltage', 1000)).toThrow(/must be <=/);
    expect(() => set('color', 'purple')).toThrow(/does not allow/);
    expect(() => set('missing', 1)).toThrow(/no parameter/);
    expect(() => set('forwardVoltage', Number.NaN)).toThrow(/finite/);
    expect(() => set('color', 'green')).not.toThrow();
  });

  it('rejects invalid commands with COMMAND_INVALID', () => {
    const project = exampleProject();
    const attempt = (command: ProjectCommand): AppError => {
      try {
        applyCommand(project, command);
      } catch (error) {
        return error as AppError;
      }
      throw new Error(`Expected ${command.type} to be rejected`);
    };
    const rejected: ProjectCommand[] = [
      { type: 'project/rename', name: '   ' },
      { type: 'component/update', componentId: 'cmp_r1', patch: { reference: '1R' } },
      { type: 'component/update', componentId: 'missing', patch: { label: 'x' } },
      { type: 'component/set-transform', componentId: 'cmp_r1', transform: { position: { x: Number.NaN, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } },
      { type: 'wire/update', wireId: 'wire_1', patch: { color: 'red' } },
      { type: 'net/update', netId: 'net_led', patch: { name: '' } },
      { type: 'extensions/set', key: 'bad key!', value: 1 },
      { type: 'project/update-settings', grid: { size: 0 } },
      { type: 'connectivity/connect', from: pin('cmp_r1', 'p1'), to: pin('cmp_r1', 'p1') },
    ];
    for (const command of rejected) {
      const error = attempt(command);
      expect(error).toBeInstanceOf(AppError);
      expect(error.code, command.type).toBe('COMMAND_INVALID');
    }
  });

  it('adds a library component and embeds its definition snapshot once', () => {
    const base = projectWithParts(0);
    const definition = twoPinDefinition('lib.part', 'R');
    const empty = { ...base, definitions: [] };
    const first = createComponentInstance(empty, definition);
    const withOne = applyCommand(empty, { type: 'component/add', component: first, definition });
    const second = createComponentInstance(withOne, definition, { position: { x: 10, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
    const withTwo = applyCommand(withOne, { type: 'component/add', component: second, definition });
    expect(withTwo.components.map((component) => component.reference)).toEqual(['R1', 'R2']);
    expect(withTwo.definitions).toHaveLength(1);
    expect(first.parameters).toEqual({ value: 100 });
    expect(() => applyCommand(withTwo, { type: 'component/add', component: second, definition })).toThrow(/already in use/);
  });

  it('applies batches atomically', () => {
    const project = exampleProject();
    const batch: ProjectCommand = {
      type: 'batch',
      label: 'test',
      commands: [
        { type: 'project/rename', name: 'A' },
        { type: 'net/update', netId: 'does-not-exist', patch: { name: 'B' } },
      ],
    };
    expect(() => applyCommand(project, batch)).toThrow(AppError);
    expect(project.name).toBe('LED ve Akım Sınırlama Direnci');
  });
});

describe('project session (undo/redo, dirty state)', () => {
  const rename = (name: string): ProjectCommand => ({ type: 'project/rename', name });

  it('tracks undo, redo and labels', () => {
    const session = new ProjectSession();
    session.load(exampleProject());
    expect(session.getState()).toMatchObject({ dirty: false, canUndo: false, canRedo: false });
    expect(session.dispatch(rename('A'))).toBe(true);
    expect(session.dispatch({ type: 'component/set-parameter', componentId: 'cmp_r1', parameterId: 'resistance', value: 1000 })).toBe(true);
    expect(session.getState()).toMatchObject({ dirty: true, canUndo: true, canRedo: false, undoLabel: 'component/set-parameter' });
    expect(session.undo()).toBe(true);
    expect(session.getDocument()?.components[1]?.parameters.resistance).toBe(330);
    expect(session.getState()).toMatchObject({ undoLabel: 'project/rename', redoLabel: 'component/set-parameter', canRedo: true });
    expect(session.redo()).toBe(true);
    expect(session.getDocument()?.components[1]?.parameters.resistance).toBe(1000);
    expect(session.redo()).toBe(false);
    session.undo();
    session.undo();
    expect(session.undo()).toBe(false);
    expect(session.getDocument()?.name).toBe('LED ve Akım Sınırlama Direnci');
  });

  it('clears the redo stack after a new change', () => {
    const session = new ProjectSession();
    session.load(exampleProject());
    session.dispatch(rename('A'));
    session.dispatch(rename('B'));
    session.undo();
    session.dispatch(rename('C'));
    expect(session.getState().canRedo).toBe(false);
    expect(session.getDocument()?.name).toBe('C');
  });

  it('is clean again after undoing back to the saved document', () => {
    const session = new ProjectSession();
    session.load(exampleProject());
    session.dispatch(rename('A'));
    session.markSaved();
    expect(session.getState().dirty).toBe(false);
    session.dispatch(rename('B'));
    expect(session.getState().dirty).toBe(true);
    session.undo();
    expect(session.getState().dirty).toBe(false);
    session.undo();
    expect(session.getState().dirty).toBe(true);
  });

  it('marks recovered documents as unsaved', () => {
    const session = new ProjectSession();
    session.load(exampleProject(), { dirty: true });
    expect(session.getState().dirty).toBe(true);
    session.markSaved();
    expect(session.getState().dirty).toBe(false);
  });

  it('coalesces rapid edits with the same key into one undo step', () => {
    let clock = 1000;
    const session = new ProjectSession({ now: () => clock, coalesceWindowMs: 500 });
    session.load(exampleProject());
    for (const x of [1, 2, 3]) {
      clock += 100;
      session.dispatch(
        { type: 'component/set-transform', componentId: 'cmp_r1', transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } },
        { coalesceKey: 'drag:cmp_r1' },
      );
    }
    expect(session.getHistoryDepth().undo).toBe(1);
    clock += 5000;
    session.dispatch(
      { type: 'component/set-transform', componentId: 'cmp_r1', transform: { position: { x: 9, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } },
      { coalesceKey: 'drag:cmp_r1' },
    );
    expect(session.getHistoryDepth().undo).toBe(2);
    session.undo();
    expect(session.getDocument()?.components[1]?.transform.position.x).toBe(3);
    session.undo();
    expect(session.getDocument()?.components[1]?.transform.position.x).toBe(0);
  });

  it('derived changes are no step: undo passes over them and redo survives them', () => {
    const session = new ProjectSession();
    session.load(exampleProject());
    const move = (x: number) => ({ type: 'component/set-transform', componentId: 'cmp_r1', transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } } }) as const;
    session.dispatch(move(7));
    session.dispatch(rename('measured'), { derived: true });
    expect(session.getHistoryDepth()).toEqual({ undo: 1, redo: 0 });
    session.undo();
    expect(session.getDocument()?.name).toBe(exampleProject().name);
    session.dispatch(rename('measured again'), { derived: true });
    expect(session.getHistoryDepth()).toEqual({ undo: 0, redo: 1 });
    session.redo();
    expect(session.getDocument()?.name).toBe('measured');
    expect(session.getDocument()?.components[1]?.transform.position.x).toBe(7);
  });

  it('limits the history depth', () => {
    const session = new ProjectSession({ historyLimit: 5 });
    session.load(exampleProject());
    for (let index = 0; index < 12; index += 1) session.dispatch(rename(`N${index}`));
    expect(session.getHistoryDepth().undo).toBe(5);
    session.setHistoryLimit(2);
    expect(session.getHistoryDepth().undo).toBe(2);
  });

  it('leaves document and history untouched when a command is invalid', () => {
    const session = new ProjectSession();
    session.load(exampleProject());
    session.dispatch(rename('A'));
    const before = session.getState();
    expect(() => session.dispatch(rename(''))).toThrow(AppError);
    expect(session.getState()).toBe(before);
    expect(session.dispatch(rename('A'))).toBe(false);
    expect(session.getState()).toBe(before);
  });

  it('notifies subscribers and exposes stable snapshots', () => {
    const session = new ProjectSession();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    session.load(exampleProject());
    const snapshot = session.getState();
    expect(session.getState()).toBe(snapshot);
    session.dispatch(rename('A'));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(session.getState().revision).toBe(snapshot.revision + 1);
    unsubscribe();
    session.dispatch(rename('B'));
    expect(listener).toHaveBeenCalledTimes(2);
    session.close();
    expect(session.getState()).toMatchObject({ document: null, dirty: false, canUndo: false });
    expect(() => session.dispatch(rename('C'))).toThrow(/No project/);
  });
});
