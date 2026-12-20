/**
 * NOTREDA Labs - 3D motoru adaptörü / 3D engine adapter (PC 2 -> PC 1).
 *
 * Bu dosyayı çekirdek uygulamada şuraya kopyalayın / copy this file to:
 *   <NOTREDA_LABS_PC01>/src/integration/adapters/engine3d.adapter.ts
 *
 * Çekirdek, bu klasördeki `*.adapter.ts` dosyalarını derleme sırasında kendisi bulur; başka
 * hiçbir çekirdek dosyası değişmez. Proje verisi ile motorun kendi modeli arasındaki tüm
 * dönüşümler (dönme sırası, breadboard oturmaları, kablolar, tanım uzantıları) paketin
 * `@notreda/engine3d/core` girişinde yapılır; ayrıntılar NOTREDA_LABS_PC02/INTEGRATION_GUIDE.md.
 *
 * The core discovers `*.adapter.ts` files in this folder at build time. Every conversion
 * between the shared contract and the engine's own model lives in `@notreda/engine3d/core`.
 */
import { createEngine3DModule } from '@notreda/engine3d/core';
import type { NotredaModule } from '../moduleTypes';

const adapter: NotredaModule<'@notreda/engine3d'> = createEngine3DModule();

export default adapter;
