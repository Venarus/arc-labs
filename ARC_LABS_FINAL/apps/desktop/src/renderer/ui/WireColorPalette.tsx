import { useEffect, useRef } from 'react';
import { useT } from '../app/hooks';
import { AUTOMATIC_WIRE_COLOR, HEX_COLOUR, WIRE_COLORS, wireColorId } from './wireColors';

export { WIRE_COLORS, wireColorId } from './wireColors';
export type { WireColorId } from './wireColors';

/**
 * Colour choice for jumper wires: the standard colours as swatches and a field for a colour of
 * the user's own. `value` is the colour that is in effect ("#rrggbb"), or null when there is none.
 * With `automatic` the first swatch leaves the colour of new wires to what they carry ("auto").
 */
export function WireColorPalette({
  value,
  onChange,
  label,
  testId,
  automatic = false,
}: {
  value: string | null | undefined;
  onChange: (color: string) => void;
  label: string;
  testId: string;
  automatic?: boolean;
}) {
  const { t, tx } = useT();
  const current = value && HEX_COLOUR.test(value) ? value.toLowerCase() : null;
  const standard = wireColorId(current);
  const custom = current !== null && standard === null;
  const input = useRef<HTMLInputElement | null>(null);
  const latest = useRef(onChange);
  latest.current = onChange;

  // The colour dialog reports every movement inside it; the wire takes the colour once, when the
  // dialog is closed ("change" of the element, which React does not expose for colour fields).
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    const commit = (): void => {
      if (HEX_COLOUR.test(element.value)) latest.current(element.value.toLowerCase());
    };
    element.addEventListener('change', commit);
    return () => element.removeEventListener('change', commit);
  }, []);

  return (
    <div className="nl-wirepalette" role="radiogroup" aria-label={label} data-testid={testId} data-value={current ?? (automatic && value === AUTOMATIC_WIRE_COLOR ? AUTOMATIC_WIRE_COLOR : '')}>
      {automatic && (
        <button
          type="button"
          role="radio"
          aria-checked={value === AUTOMATIC_WIRE_COLOR}
          aria-label={t('viewport.wireColorAuto')}
          data-tip={t('viewport.wireColorAutoHint')}
          className="nl-wirepalette__swatch nl-wirepalette__swatch--auto"
          data-testid={`${testId}-auto`}
          onClick={() => onChange(AUTOMATIC_WIRE_COLOR)}
        />
      )}
      {WIRE_COLORS.map((entry) => {
        const name = tx(`wireColors.${entry.id}`);
        return (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={standard === entry.id}
            aria-label={name}
            data-tip={name}
            className="nl-wirepalette__swatch"
            style={{ background: entry.color }}
            data-testid={`${testId}-${entry.id}`}
            onClick={() => onChange(entry.color)}
          />
        );
      })}
      <label className="nl-wirepalette__custom" data-active={custom} data-tip={t('viewport.wireColorCustom')} style={custom && current ? { background: current } : undefined}>
        <input ref={input} type="color" defaultValue={current ?? '#ff3fa4'} aria-label={t('viewport.wireColorCustom')} data-testid={`${testId}-custom`} />
      </label>
    </div>
  );
}
