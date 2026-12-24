/**
 * Measured figures of motors the library sells by name, and the constants of the motor model that follow from
 * them. A data sheet gives the free speed, the current without load and the current of the held shaft at one
 * voltage; from these
 *
 *   R = U / I_stall,   k = (U − R · I₀) / ω₀,   T_friction = k · I₀.
 *
 * With the friction the model answers as the real motor does: it stops when the current goes away.
 */
export interface MotorData {
  /** Voltage the figures hold for (V). */
  volts: number;
  /** Free speed of the shaft that comes out of the housing (rpm), and the gear ratio in front of it. */
  shaftRpm: number;
  gear: number;
  /** Current without load and with the shaft held (A). */
  noLoad: number;
  stall: number;
  /** Inertia of the rotor (kg·m²): an estimate from its size, no data sheet states it. */
  inertia: number;
  source: string;
}

export const MOTOR_DATA: Readonly<Record<string, MotorData>> = {
  'tt-gear-motor': { volts: 6, shaftRpm: 250, gear: 48, noLoad: 0.16, stall: 1.5, inertia: 1e-7, source: 'Adafruit 3777, DC Gearbox Motor "TT Motor"' },
};

/** Constants of the `dc-motor` model for a motor with these figures. */
export function motorConstants(data: MotorData): Record<string, number> {
  const speed = (data.shaftRpm * data.gear * 2 * Math.PI) / 60;
  const resistance = data.volts / data.stall;
  const constant = (data.volts - resistance * data.noLoad) / speed;
  const digits = (value: number): number => Number(value.toPrecision(4));
  return { resistance: digits(resistance), torqueConstant: digits(constant), backEmfConstant: digits(constant), frictionTorque: digits(constant * data.noLoad), viscousFriction: 0, inertia: data.inertia };
}
