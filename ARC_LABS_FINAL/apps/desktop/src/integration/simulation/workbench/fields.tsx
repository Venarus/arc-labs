import { Crosshair, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PinReference, Project } from '@notreda/shared';
import { useStore } from '../../../renderer/app/hooks';
import { uiStore } from '../../../renderer/app/stores';
import { CommitField, IconButton, Select } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import { definitionOf, parseValue, useProject, useTexts } from './environment';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="nl-sim-field">
      <span className="nl-sim-field__label" data-tip={hint}>
        {label}
      </span>
      <div className="nl-sim-field__control">{children}</div>
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  unit: string;
  onCommit(value: number): void;
  min?: number;
  max?: number;
  /** The smallest value is excluded (a duration, a frequency). */
  positive?: boolean;
  disabled?: boolean;
  testId?: string;
}

/** A value in SI units, entered and shown in engineering notation ("4.7k", "100n", "10 ms"). */
export function NumberField({ label, value, unit, onCommit, min, max, positive, disabled, testId }: NumberFieldProps) {
  const { format } = useTexts();
  return (
    <Field label={label}>
      <CommitField
        value={format(value, unit, 6)}
        editValue={String(value)}
        ariaLabel={label}
        mono
        disabled={disabled}
        testId={testId}
        onCommit={(text) => {
          const parsed = parseValue(text);
          if (!Number.isFinite(parsed)) return false;
          if (positive && !(parsed > 0)) return false;
          if (min !== undefined && parsed < min) return false;
          if (max !== undefined && parsed > max) return false;
          onCommit(parsed);
          return true;
        }}
      />
    </Field>
  );
}

/** A pin of the selection of the 3D view: the first free pin of a component, an end of a wire, a pin of a net. */
function pinFromSelection(project: Project, taken: PinReference | null): PinReference | null {
  const selection = uiStore.getState().selection;
  if (!selection) return null;
  if (selection.kind === 'wire') {
    const wire = project.wires.find((candidate) => candidate.id === selection.id);
    return wire ? { ...wire.from } : null;
  }
  if (selection.kind === 'net') {
    const pin = project.nets.find((candidate) => candidate.id === selection.id)?.pins[0];
    return pin ? { ...pin } : null;
  }
  const component = project.components.find((candidate) => candidate.id === selection.id);
  const definition = component ? definitionOf(component) : undefined;
  if (!component || !definition) return null;
  // The second probe on the same component takes the next pin.
  const pin = definition.pins.find((candidate) => !(taken?.componentId === component.id && taken.pinId === candidate.id));
  return pin ? { componentId: component.id, pinId: pin.id } : null;
}

interface PinPickerProps {
  label: string;
  value: PinReference | null;
  onChange(pin: PinReference | null): void;
  /** The other probe of the same instrument, so that "from selection" does not pick the same pin twice. */
  other?: PinReference | null;
  testId?: string;
}

/** Connects a probe or an instrument lead to a pin: by component and pin, or from the selection of the 3D view. */
export function PinPicker({ label, value, onChange, other = null, testId }: PinPickerProps) {
  const { s } = useTexts();
  const project = useProject();
  const hasSelection = useStore(uiStore, (state) => state.selection !== null);
  if (!project) return null;
  const component = value ? project.components.find((candidate) => candidate.id === value.componentId) : undefined;
  const definition = component ? definitionOf(component) : undefined;
  const componentOptions = [{ value: '', label: s('none') }, ...project.components.map((candidate) => ({ value: candidate.id, label: candidate.reference }))];
  const pinOptions = (definition?.pins ?? []).map((pin) => ({ value: pin.id, label: pin.name && pin.name !== pin.id ? `${pin.id} — ${pin.name}` : pin.id }));

  return (
    <Field label={label}>
      <div className="nl-sim-pin" data-testid={testId} data-pin={value ? `${component?.reference ?? '?'}.${value.pinId}` : ''}>
        <Select
          value={component ? component.id : ''}
          options={componentOptions}
          ariaLabel={`${label}: ${s('component')}`}
          testId={testId ? `${testId}-component` : undefined}
          onChange={(componentId) => {
            const next = project.components.find((candidate) => candidate.id === componentId);
            const firstPin = next ? definitionOf(next)?.pins[0] : undefined;
            onChange(next && firstPin ? { componentId: next.id, pinId: firstPin.id } : null);
          }}
        />
        <Select
          value={value && definition ? value.pinId : ''}
          options={pinOptions.length > 0 ? pinOptions : [{ value: '', label: '—' }]}
          ariaLabel={`${label}: ${s('pin')}`}
          disabled={!component || pinOptions.length === 0}
          testId={testId ? `${testId}-pin` : undefined}
          onChange={(pinId) => {
            if (component && pinId) onChange({ componentId: component.id, pinId });
          }}
        />
        <IconButton
          label={s('fromSelection')}
          hint={s('fromSelectionTip')}
          icon={<Crosshair {...ICON} />}
          disabled={!hasSelection}
          data-testid={testId ? `${testId}-selection` : undefined}
          onClick={() => {
            const pin = pinFromSelection(project, other);
            if (pin) onChange(pin);
          }}
        />
        <IconButton label={s('clear')} icon={<X {...ICON} />} disabled={!value} onClick={() => onChange(null)} />
      </div>
    </Field>
  );
}
