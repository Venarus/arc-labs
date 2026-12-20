import { MICROCONTROLLER_MODELS } from '../microcontrollers/boards.ts';
import { ANALOG_IC_MODELS } from './library/analog-ics.ts';
import { BASIC_MODELS } from './library/basic.ts';
import { DEVICE_MODELS } from './library/devices.ts';
import { DIGITAL_MODELS } from './library/digital.ts';
import { PLACEHOLDER_MODELS } from './library/placeholders.ts';
import { SEMICONDUCTOR_MODELS } from './library/semiconductors.ts';
import { ModelRegistry } from './registry.ts';
import type { ComponentSimulationModel } from './types.ts';

/** Yerleşik modellerin tam listesi (kayıt sırası kararlıdır). */
export function builtinModels(): ComponentSimulationModel[] {
  return [...BASIC_MODELS, ...SEMICONDUCTOR_MODELS, ...ANALOG_IC_MODELS, ...DEVICE_MODELS, ...DIGITAL_MODELS, ...MICROCONTROLLER_MODELS, ...PLACEHOLDER_MODELS];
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
