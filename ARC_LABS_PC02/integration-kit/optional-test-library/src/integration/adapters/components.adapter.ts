/**
 * NOTREDA Labs - GEÇİCİ test bileşenleri adaptörü / TEMPORARY test component adapter.
 *
 * İSTEĞE BAĞLI. Gerçek bileşen kütüphanesi PC 3'ün işidir (@notreda/components). Bu dosya,
 * PC 3 teslim edilene kadar 3D motorunu çekirdek uygulamanın içinde deneyebilmek için
 * motorun dokuz geçici test bileşenini (adları "(test)" ile biter) kütüphane olarak sunar.
 * PC 3'ün adaptörü geldiğinde BU DOSYAYI SİLİN: çekirdek her modül kimliği için tek modül
 * kabul eder.
 *
 * OPTIONAL. Offers the nine temporary test components of the 3D engine as a component
 * library, so that the engine can be tried inside the core application before PC 3's library
 * is connected. Delete this file when the real `components.adapter.ts` arrives.
 *
 * Kopyalanacak yer / copy to:
 *   <NOTREDA_LABS_PC01>/src/integration/adapters/components.adapter.ts
 * Ayrıca / also copy the folder:
 *   <NOTREDA_LABS_PC02>/assets/test  ->  <NOTREDA_LABS_PC01>/module-assets/test
 */
import { createTestLibraryModule } from '@notreda/engine3d/core';
import type { NotredaModule } from '../moduleTypes';

const adapter: NotredaModule<'@notreda/components'> = createTestLibraryModule();

export default adapter;
