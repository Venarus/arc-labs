/** The device tables, in the order they are searched. */
import { ANALOG_DEVICES } from './analog.js';
import { BOARD_DEVICES } from './boards.js';
import { DIGITAL_DEVICES } from './digital.js';
import { DISCRETE_DEVICES } from './discretes.js';
import { DISPLAY_DEVICES } from './displays.js';
import { LAB_DEVICES } from './lab.js';
import { POWER_DEVICES } from './power.js';
import { SENSOR_DEVICES } from './sensors.js';
import type { DeviceRow } from './types.js';

export { displayFace } from './faces.js';
export type { DigitLayout, DisplayFace } from './faces.js';
export { DEVICE_INPUTS } from './inputs.js';
export { pinKey } from './types.js';
export type { DeviceInput, DeviceRow } from './types.js';

export const DEVICE_TABLES: Readonly<Record<string, readonly DeviceRow[]>> = {
  discretes: DISCRETE_DEVICES,
  analog: ANALOG_DEVICES,
  boards: BOARD_DEVICES,
  sensors: SENSOR_DEVICES,
  power: POWER_DEVICES,
  digital: DIGITAL_DEVICES,
  displays: DISPLAY_DEVICES,
  lab: LAB_DEVICES,
};
