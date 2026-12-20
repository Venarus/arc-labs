import type { ComponentDefinition } from '../shared/types.ts';
import type { ComponentSimulationModel, ModelCapability, ModelPinSpec } from './types.ts';

export const CAPABILITY_LABELS_TR: Record<ModelCapability, string> = {
  'validated-full': 'Tam uygulanmış ve doğrulanmış',
  'validated-simplified': 'Basitleştirilmiş ve doğrulanmış',
  experimental: 'Deneysel',
  'not-implemented': 'Uygulanmadı',
  unsupported: 'Desteklenmiyor',
};

export class ModelRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelRegistrationError';
  }
}

/**
 * Simülasyon model kaydı. Bileşen kütüphanesi (PC 3) büyüdükçe yeni modeller
 * `register` ile eklenir; aynı kimlik iki kez kaydedilemez (`replace` verilmedikçe).
 */
export class ModelRegistry {
  private readonly models = new Map<string, ComponentSimulationModel>();
  private readonly aliasIndex = new Map<string, string>();

  register(model: ComponentSimulationModel, options: { replace?: boolean } = {}): void {
    validateModel(model);
    const key = model.modelId.toLowerCase();
    if (!options.replace && (this.models.has(key) || this.aliasIndex.has(key))) {
      throw new ModelRegistrationError(`Model kimliği zaten kayıtlı: ${model.modelId}`);
    }
    this.models.set(key, model);
    for (const alias of model.aliases ?? []) {
      const aliasKey = alias.toLowerCase();
      const existing = this.aliasIndex.get(aliasKey);
      if (!options.replace && ((existing !== undefined && existing !== key) || this.models.has(aliasKey))) {
        throw new ModelRegistrationError(`Model takma adı zaten kullanımda: ${alias}`);
      }
      this.aliasIndex.set(aliasKey, key);
    }
  }

  /** Model kimliği veya takma adıyla arar (büyük/küçük harfe duyarsız). */
  get(idOrAlias: string): ComponentSimulationModel | undefined {
    const key = idOrAlias.toLowerCase();
    return this.models.get(key) ?? this.models.get(this.aliasIndex.get(key) ?? '');
  }

  has(idOrAlias: string): boolean {
    return this.get(idOrAlias) !== undefined;
  }

  list(): ComponentSimulationModel[] {
    return Array.from(this.models.values());
  }

  /** Yetenek durumuna göre sayım (tamamlama raporu için). */
  countByCapability(): Record<ModelCapability, number> {
    const counts: Record<ModelCapability, number> = {
      'validated-full': 0,
      'validated-simplified': 0,
      experimental: 0,
      'not-implemented': 0,
      unsupported: 0,
    };
    for (const model of this.models.values()) counts[model.capability]++;
    return counts;
  }

  /** Kayıt kopyası (motor örnekleri arasında yalıtım için). */
  clone(): ModelRegistry {
    const copy = new ModelRegistry();
    for (const model of this.models.values()) copy.register(model, { replace: true });
    return copy;
  }
}

function validateModel(model: ComponentSimulationModel): void {
  if (typeof model.modelId !== 'string' || model.modelId.trim().length === 0) {
    throw new ModelRegistrationError('Model kimliği boş olamaz.');
  }
  const pinIds = new Set<string>();
  for (const pin of model.pins) {
    const names = [pin.id, ...(pin.aliases ?? [])].map((name) => name.toLowerCase());
    for (const name of names) {
      if (pinIds.has(name)) {
        throw new ModelRegistrationError(`'${model.modelId}' modelinde yinelenen bacak adı: ${name}`);
      }
      pinIds.add(name);
    }
  }
  const implemented = model.capability !== 'not-implemented' && model.capability !== 'unsupported';
  const hasBehaviour =
    model.buildAnalog !== undefined ||
    model.buildDigital !== undefined ||
    model.domain === 'connectivity' ||
    model.domain === 'instrument' ||
    model.domain === 'microcontroller';
  if (implemented && !hasBehaviour) {
    throw new ModelRegistrationError(
      `'${model.modelId}' modeli '${model.capability}' olarak bildirilmiş ama davranış uygulaması yok.`,
    );
  }
  if (!implemented && (model.buildAnalog !== undefined || model.buildDigital !== undefined)) {
    throw new ModelRegistrationError(
      `'${model.modelId}' modeli uygulanmamış olarak bildirilmiş ama davranış içeriyor; yetenek durumunu düzeltin.`,
    );
  }
  if (
    (model.capability === 'validated-full' || model.capability === 'validated-simplified') &&
    model.domain !== 'connectivity' &&
    (model.validation === undefined || model.validation.tests.length === 0)
  ) {
    throw new ModelRegistrationError(
      `'${model.modelId}' modeli doğrulanmış olarak bildirilmiş ama doğrulama kaydı (test listesi) yok.`,
    );
  }
}

/** Model bacak kimliğini verilen adla (kimlik veya takma ad) eşler. */
export function resolveModelPin(model: ComponentSimulationModel, name: string): ModelPinSpec | undefined {
  const key = name.toLowerCase();
  for (const pin of model.pins) {
    if (pin.id.toLowerCase() === key) return pin;
  }
  for (const pin of model.pins) {
    if ((pin.aliases ?? []).some((alias) => alias.toLowerCase() === key)) return pin;
  }
  return undefined;
}

/**
 * Bileşen kütüphanesi tanımı verilmediğinde kullanılan yerleşik tanım:
 * tanım kimliği = model kimliği, bacaklar = model bacakları.
 */
export function builtinDefinition(model: ComponentSimulationModel): ComponentDefinition {
  return {
    id: model.modelId,
    name: model.displayName.tr,
    category: model.category,
    pins: model.pins.map((pin) => ({ id: pin.id, name: pin.id })),
    simulation: { modelId: model.modelId },
  };
}
