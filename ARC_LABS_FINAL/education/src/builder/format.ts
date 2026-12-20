/** Numbers the way the library shows them: Turkish decimal comma, SI prefixes, units. */

const PREFIXES: readonly [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/** A number with at most `digits` significant digits and a decimal comma. */
export function plain(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const rounded = Number(value.toPrecision(digits));
  const text = Math.abs(rounded) >= 1e6 || Math.abs(rounded) < 1e-4 ? rounded.toExponential(digits - 1) : String(rounded);
  return text.replace('.', ',');
}

/** "2,88 V", "21,1 mA", "1,59 kHz". Quantities without a unit are written as plain numbers. */
export function formatValue(value: number, unit: string, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  if (unit === '') return plain(value, digits);
  if (value === 0) return `0 ${unit}`;
  const magnitude = Math.abs(value);
  const [factor, prefix] = PREFIXES.find(([scale]) => magnitude >= scale * 0.9995) ?? (PREFIXES[PREFIXES.length - 1] as [number, string]);
  return `${plain(value / factor, digits)} ${prefix}${unit}`;
}

/** The value of a part for the list of materials: "330 Ω", "100 µF", "9 V". */
export function partValue(parameters: Readonly<Record<string, unknown>>): string | undefined {
  const number = (key: string): number | undefined => (typeof parameters[key] === 'number' ? (parameters[key] as number) : undefined);
  const resistance = number('resistance');
  if (resistance !== undefined) return formatValue(resistance, 'Ω');
  const capacitance = number('capacitance');
  if (capacitance !== undefined) return formatValue(capacitance, 'F');
  const inductance = number('inductance');
  if (inductance !== undefined) return formatValue(inductance, 'H');
  const voltage = number('voltage');
  if (voltage !== undefined) return formatValue(voltage, 'V');
  const zener = number('zenerVoltage');
  if (zener !== undefined) return formatValue(zener, 'V');
  return undefined;
}
