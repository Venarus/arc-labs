import { MICROCONTROLLER_MODELS } from '../microcontrollers/boards.ts';
import { BOARD_MODELS } from './library/boards.ts';
import { BUS_SENSOR_MODELS } from './library/busSensors.ts';
import { ANALOG_IC_MODELS } from './library/analog-ics.ts';
import { ANALOG_SPECIAL_MODELS } from './library/analogSpecials.ts';
import { AUDIO_MODELS } from './library/audio.ts';
import { BASIC_MODELS } from './library/basic.ts';
import { CHARGER_MODELS } from './library/chargers.ts';
import { CONVERTER_MODELS } from './library/converters.ts';
import { DEVICE_MODELS } from './library/devices.ts';
import { DIGITAL_MODELS } from './library/digital.ts';
import { DISCRETE_MODELS } from './library/discretes.ts';
import { DRIVER_MODELS } from './library/drivers.ts';
import { EXTENDED_MODELS } from './library/extended.ts';
import { FAMILY_MODELS } from './library/families.ts';
import { GATE_DRIVER_MODELS } from './library/gateDrivers.ts';
import { LOGIC_FAMILY_MODELS } from './library/logic-family.ts';
import { CLOCK_MODELS } from './library/clocks.ts';
import { LINK_MODELS } from './library/links.ts';
import { TIMER_AND_POT_MODELS } from './library/timersAndPots.ts';
import { MEMORY_MODELS } from './library/memories.ts';
import { PERIPHERAL_MODELS } from './library/peripherals.ts';
import { REMOTE_CODEC_MODELS } from './library/remoteCodecs.ts';
import { DISPLAY_DRIVER_MODELS } from './library/displayDrivers.ts';
import { GRAPHIC_DISPLAY_MODELS } from './library/graphicDisplays.ts';
import { LAB_INSTRUMENT_MODELS } from './library/labInstruments.ts';
import { PORT_EXPANDER_MODELS } from './library/portExpanders.ts';
import { MODULE_MODELS } from './library/modules.ts';
import { MOTOR_DRIVER_MODELS } from './library/motorDrivers.ts';
import { OPTO_MODELS } from './library/opto.ts';
import { OWN_PART_MODELS } from './library/ownPart.ts';
import { POWER_CONVERTER_MODELS } from './library/powerConverters.ts';
import { PWM_CONTROLLER_MODELS } from './library/pwmControllers.ts';
import { SEMICONDUCTOR_MODELS } from './library/semiconductors.ts';
import { SERIAL_MODULE_MODELS } from './library/serialModules.ts';
import { SINGLE_WIRE_MODELS } from './library/singleWire.ts';
import { WIRELESS_MODELS } from './library/wireless.ts';
import { ModelRegistry } from './registry.ts';
import type { ComponentSimulationModel } from './types.ts';

/** Yerleşik modellerin tam listesi (kayıt sırası kararlıdır). */
export function builtinModels(): ComponentSimulationModel[] {
  return [
    ...BASIC_MODELS,
    ...SEMICONDUCTOR_MODELS,
    ...DISCRETE_MODELS,
    ...OPTO_MODELS,
    ...ANALOG_IC_MODELS,
    ...ANALOG_SPECIAL_MODELS,
    ...AUDIO_MODELS,
    ...CONVERTER_MODELS,
    ...DEVICE_MODELS,
    ...EXTENDED_MODELS,
    ...MODULE_MODELS,
    ...SINGLE_WIRE_MODELS,
    ...BUS_SENSOR_MODELS,
    ...SERIAL_MODULE_MODELS,
    ...WIRELESS_MODELS,
    ...FAMILY_MODELS,
    ...DRIVER_MODELS,
    ...MOTOR_DRIVER_MODELS,
    ...GATE_DRIVER_MODELS,
    ...POWER_CONVERTER_MODELS,
    ...PWM_CONTROLLER_MODELS,
    ...CHARGER_MODELS,
    ...DIGITAL_MODELS,
    ...LOGIC_FAMILY_MODELS,
    ...MEMORY_MODELS,
    ...CLOCK_MODELS,
    ...LINK_MODELS,
    ...TIMER_AND_POT_MODELS,
    ...PORT_EXPANDER_MODELS,
    ...PERIPHERAL_MODELS,
    ...REMOTE_CODEC_MODELS,
    ...DISPLAY_DRIVER_MODELS,
    ...GRAPHIC_DISPLAY_MODELS,
    ...LAB_INSTRUMENT_MODELS,
    ...MICROCONTROLLER_MODELS,
    ...BOARD_MODELS,
    ...OWN_PART_MODELS,
  ];
}

/** Yerleşik modellerle doldurulmuş yeni bir kayıt oluşturur. */
export function createDefaultRegistry(): ModelRegistry {
  const registry = new ModelRegistry();
  for (const model of builtinModels()) registry.register(model);
  return registry;
}

export { ModelRegistry, ModelRegistrationError, CAPABILITY_LABELS_TR, builtinDefinition, resolveModelPin } from './registry.ts';
export { resolveParameters } from './params.ts';
export type {
  AnalogBuildContext,
  ComponentSimulationModel,
  ComponentStateContext,
  ComponentStateOutput,
  LogicFamily,
  ModelCapability,
  ModelDomain,
  ModelFidelity,
  ModelPinSpec,
  ModelRating,
  ParamReader,
  ParameterSpec,
  ValidationRecord,
} from './types.ts';
export { ParameterError } from './types.ts';
