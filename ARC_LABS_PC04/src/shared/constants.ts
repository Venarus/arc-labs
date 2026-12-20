/** Fiziksel sabitler (SI, CODATA 2018 tam değerleri). */
export const BOLTZMANN = 1.380649e-23;
export const ELEMENTARY_CHARGE = 1.602176634e-19;
export const ZERO_CELSIUS_KELVIN = 273.15;

/** Isıl gerilim kT/q (V). */
export function thermalVoltage(temperatureC: number): number {
  return (BOLTZMANN * (temperatureC + ZERO_CELSIUS_KELVIN)) / ELEMENTARY_CHARGE;
}

/** Model parametrelerinin tanımlandığı anma sıcaklığı (°C). */
export const NOMINAL_TEMPERATURE_C = 25;

/** Mantık durumları (Uint8 olarak saklanır). */
export const LOGIC_LOW = 0;
export const LOGIC_HIGH = 1;
export const LOGIC_UNKNOWN = 2;
export const LOGIC_HIGH_Z = 3;
export type LogicValue = 0 | 1 | 2 | 3;

export const LOGIC_SYMBOLS = ['L', 'H', 'X', 'Z'] as const;
