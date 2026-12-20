# INTEGRATION_GUIDE — PC 2–5 modüllerinin çekirdeğe bağlanması

> **English summary.** The core never imports a module package directly. Each module is
> connected by one adapter file in `src/integration/adapters/` that default-exports a
> `NotredaModule` (`manifest` + `activate(context)` + optional `deactivate()`). Adapters are
> discovered at build time and loaded lazily. `activate()` returns the module API described in
> `src/integration/moduleApis.ts`. Modules read and change the project only through the
> `ModuleContext` they receive. Until an adapter exists the UI shows the module as
> "Yüklü değil" (not installed) and every dependent function is disabled.

Durum: bu bilgisayarda dört modülün hiçbiri yok. Entegrasyon, PC 2–5 klasörleri teslim
edildikten sonra yapılacaktır; bu belge o adımların tarifidir.

## 1. Temel ilkeler

1. **Tek sınır:** modül paketini içe aktaran tek yer kendi adaptör dosyasıdır.
2. **Tek veri kaynağı:** proje belgesi çekirdektedir. Modüller `context.project` ile okur,
   `context.project.dispatch(command)` ile değiştirir. Kendi kopyalarını yetkili saymazlar.
3. **Tek bağlantı modeli:** bağlantılar `connectivity/*` komutlarıyla kurulur; koordinattan
   bağlantı çıkarılmaz.
4. **Sözleşmeye uygun veri:** çekirdeğe verilen tanımlar ve sonuçlar şemaya karşı
   doğrulanır; uymayanlar reddedilir.
5. **Yalıtım:** modül hataları kabuğu düşürmez; yine de modül `dispose()`/`deactivate()` ile
   tüm kaynaklarını (GPU belleği, worker, dinleyici) bırakmak zorundadır.

## 2. Modülün dışa aktarması gereken nesne

```ts
import type { NotredaModule } from '@notreda/core';

const module: NotredaModule<'@notreda/engine3d'> = {
  manifest: {
    id: '@notreda/engine3d',            // dört kimlikten biri
    version: '1.0.0',                   // modül sürümü (semver)
    contractVersion: '1.0.0',           // hedeflenen sözleşme sürümü
    displayName: { tr: '3D Motoru', en: '3D Engine' },
    capabilities: ['engine3d.viewport', 'engine3d.placement', 'engine3d.wiring'],
  },
  activate(context) { /* API nesnesini döndürür (eşzamanlı veya Promise) */ },
  deactivate() { /* tüm kaynakları bırakır */ },
};
```

Kayıt sırasında denetlenenler ve olası ret kodları:

| Denetim | Ret kodu |
| --- | --- |
| Nesne biçimi, `activate` işlevi, semver alanları | `MANIFEST_INVALID` |
| Kimlik dört modülden biri mi | `UNKNOWN_MODULE` |
| Sözleşme: aynı MAJOR, modül MINOR ≤ çekirdek MINOR | `CONTRACT_INCOMPATIBLE` (arayüzde "Uyumsuz") |
| Yetenek başka modüle ait mi | `CAPABILITY_NOT_ALLOWED` |
| Aynı modül zaten kayıtlı/etkin mi | `ALREADY_REGISTERED` |
| `activate()` 15 s içinde bitti mi | `ACTIVATION_TIMEOUT` |
| `activate()` hata verdi mi | `ACTIVATION_FAILED` |
| Bildirilen yeteneklerin gerektirdiği işlevler API'de var mı | `API_INCOMPLETE` |

## 3. Yetenekler ve gereken API işlevleri

| Yetenek | Modül | Gerekli işlev | Çekirdekteki etkisi |
| --- | --- | --- | --- |
| `engine3d.viewport` | engine3d | `createViewport` | 3D Tasarım alanında motor görünümü; referans ızgarası kalkar |
| `engine3d.placement` | engine3d | `createViewport` (+ `beginPlacement`) | Kütüphaneden ekleme motora devredilir |
| `engine3d.wiring`, `engine3d.breadboard` | engine3d | `createViewport` | Bilgi amaçlı |
| `components.library` | components | `listDefinitions` | Kütüphane paneli dolar |
| `components.models`, `components.thumbnails` | components | `listDefinitions` | Bilgi amaçlı |
| `simulation.run` | simulation | `start`, `getSupportedAnalyses` | Başlat/Duraklat/Durdur etkinleşir |
| `simulation.workbench` | simulation | `createWorkbench` | Simülasyon çalışma alanı görünümü |
| `simulation.analog/digital/microcontroller/instruments` | simulation | `start` | Bilgi amaçlı |
| `schematic.editor` | pcb-schematic | `createSchematicEditor` | Şematik çalışma alanı |
| `pcb.editor` | pcb-schematic | `createPcbEditor` | PCB Tasarımı çalışma alanı |
| `pcb.view3d` | pcb-schematic | `createPcb3DView` | 3D PCB çalışma alanı |
| `pcb.drc` | pcb-schematic | `runDesignRuleCheck` | (çekirdek çağrısı entegrasyonda eklenecek) |
| `pcb.routing`, `pcb.manufacturing-export` | pcb-schematic | — | Bilgi amaçlı; dışa aktarım için §4 `exchange` |
| `pcb.drawing-export` | pcb-schematic | `describeDrawing`, `exportDrawing` | Şematik ve kart çizimleri (SVG sayfaları; PDF'yi kabuk üretir) |

Tanım: `src/integration/capabilities.ts`.

## 4. `ModuleContext` — çekirdeğin modüle verdiği hizmetler

| Üye | Ne sağlar |
| --- | --- |
| `host` | `{ name, version, contractVersion }` |
| `project.getDocument()` | Geçerli değişmez `Project` veya `null` |
| `project.subscribe(listener)` | Belge her değiştiğinde çağrılır (aboneliği iptal eden işlev döner) |
| `project.dispatch(command, { label?, coalesceKey? })` | Tek değişiklik yolu. Geçersiz komutta `AppError('COMMAND_INVALID')` fırlatır. Sürükleme gibi sürekli işlemlerde `coalesceKey` verin: tek geri alma adımı olur |
| `project.undo()`, `project.redo()` | |
| `selection.get/set/subscribe` | `{ kind: 'component' \| 'wire' \| 'net', id } \| null` — tüm görünümlerde ortak seçim |
| `definitions.resolve(id)`, `list()`, `subscribe()` | Önce projeye gömülü tanım, sonra kütüphane |
| `modules.isActive/hasCapability/getApi/subscribe` | Diğer modüllere erişim (ör. motorun kütüphaneden URL çözmesi) |
| `diagnostics.report({ severity, message, details? })` | Tanılama paneline ileti |
| `logger.debug/info/warn/error` | Yerel günlük dosyası |
| `locale.getLanguage()`, `subscribe()` | `tr` / `en` |
| `assets.resolveUrl(relativePath)` | `notreda://app/module-assets/<yol>`; güvensiz yolda hata fırlatır |
| `exchange.registerExporter/registerImporter` | Dosya ▸ Dışa/İçe Aktar menüsüne biçim ekler (ör. Gerber zip → `Uint8Array`) |

## 5. Modül başına beklenen API

Kaynak: `src/integration/moduleApis.ts`. Sınırdan yalnızca DOM öğeleri, düz veri ve sözleşme
tipleri geçer; Three.js, React veya Electron nesnesi geçmez.

### PC 2 — `@notreda/engine3d`

```ts
interface Engine3DApi {
  createViewport(container: HTMLElement, options: {
    gridVisible: boolean; gridSize: number;           // mm
    tool: 'select' | 'move' | 'rotate' | 'wire' | 'pan' | 'orbit';
    orientation: 'isometric' | 'top' | 'front' | 'right' | 'back' | 'left' | 'bottom';
    powerPreference: 'default' | 'high-performance' | 'low-power';
    maxPixelRatio: number;
  }): Engine3DViewport | Promise<Engine3DViewport>;
}
interface Engine3DViewport {
  setView(orientation): void;  zoom(direction: 'in' | 'out'): void;  zoomToFit(): void;
  setTool(tool): void;         setGridVisible(visible: boolean): void;
  beginPlacement?(definitionId: string): void;
  beginDragPlacement?(definitionId: string): boolean;   // kütüphaneden sürükle-bırak: dragstart
  endDragPlacement?(): void;                            // dragend
  setActive?(active: boolean): void;
  getStats?(): { fps?: number; frameTimeMs?: number; drawCalls?: number; triangles?: number } | null;
  dispose(): void;
}
```

Beklenen davranış: sahneyi `context.project` belgesinden kurar ve abone olur; seçim için
`context.selection`; taşıma/döndürme `component/set-transform`; kablolama
`connectivity/connect` (`kind: 'jumper'`), breadboard'a takma `kind: 'contact'`; model URL'leri
`context.assets.resolveUrl(definition.assets.model)`; GLB metre → mm için × 1000. Çalışma alanı
değişince çekirdek `dispose()` çağırır; geri dönüldüğünde yeni görünüm ister. `getStats()`
varsa değerler durum çubuğunda gösterilir (saniyede bir okunur).

### PC 3 — `@notreda/components`

```ts
interface ComponentLibraryApi {
  listDefinitions(): readonly ComponentDefinition[] | Promise<readonly ComponentDefinition[]>;
  resolveAssetUrl?(relativePath: string): string;   // küçük resimler için; yoksa module-assets kullanılır
  onDidChange?(listener: () => void): () => void;
}
```

Her tanım `ComponentDefinition` şemasına karşı doğrulanır; geçersiz, pin kimliği yinelenen
veya güvensiz varlık yolu içeren tanımlar reddedilir ve sayısı "Uyarılar"da raporlanır.
Varlık dosyaları `module-assets/` altına, tanımlardaki göreli yollarla eşleşecek biçimde
kopyalanır (paketlemede `resources/module-assets`).

### PC 4 — `@notreda/simulation`

```ts
interface SimulationApi {
  getSupportedAnalyses(): readonly SimulationAnalysisType[];
  start(request: SimulationRequest, observer: {
    onStateChange?(state: 'running' | 'paused' | 'stopped' | 'completed' | 'failed'): void;
    onProgress?(progress: { fraction?: number; simulatedTime?: number }): void;
    onResult(result: SimulationResult): void;
    onError(error: { code: string; message: string }): void;
  }): { pause(): void; resume(): void; stop(): void; getState(): string };
  createWorkbench?(container: HTMLElement): MountedView | Promise<MountedView>;
}
```

`start()` hemen dönmeli, hesaplamayı arayüz iş parçacığı dışında (Web Worker/WASM) yapmalıdır.
İstek kendi kendine yeterlidir (`circuit.components`, `nets`, `definitions`). Sonuçlar şemaya
karşı doğrulanır; uymayan sonuç gösterilmez ve modül hatası sayılır. CSP `'wasm-unsafe-eval'`
ve `worker-src 'self' blob:` izinlerini içerir.

### PC 5 — `@notreda/pcb-schematic`

```ts
interface PcbSchematicApi {
  createSchematicEditor?(container: HTMLElement): MountedView | Promise<MountedView>;
  createPcbEditor?(container: HTMLElement): MountedView | Promise<MountedView>;
  createPcb3DView?(container: HTMLElement): MountedView | Promise<MountedView>;
  runDesignRuleCheck?(project: Project): DesignRuleViolation[] | Promise<DesignRuleViolation[]>;
}
interface MountedView { dispose(): void; setActive?(active: boolean): void; getStats?(): ViewStats | null }
```

Şematik/PCB belgeleri `schematic/replace` ve `pcb/replace` komutlarıyla yazılır; öğeler
`componentId`/`netId` başvurur. Bağlantı değişiklikleri `connectivity/*` komutlarıyla yapılır.
Üretim çıktıları `context.exchange.registerExporter({ id, label, extension, export })` ile
eklenir.

## 6. Adım adım entegrasyon

1. **Klasörleri yerleştirin** (ör. `..\ARC_LABS_PC02` … `PC05`). Her birini kendi
   belgesine göre derleyin.
2. **Paketleri bağlayın:** `npm install ..\ARC_LABS_PC02` (veya `file:` bağımlılığı / npm
   workspaces). `react`, `react-dom` ve `three` modüllerde `peerDependencies` olmalıdır;
   `vite.renderer.config.ts` içinde `resolve.dedupe` bu üçünü tek kopyaya indirir.
   Çekirdek `three@0.187.0` sürümünü sabitler.
3. **Adaptörü yazın:** `src/integration/adapters/adapter.template.txt` dosyasını
   `<modül>.adapter.ts` adıyla kopyalayın (`components`, `engine3d`, `simulation`,
   `pcb-schematic`). Modülün gerçek dışa aktarımlarını beklenen arayüze burada eşleyin;
   alan adı/birim farklarını burada dönüştürün.
4. **Varlıkları kopyalayın:** PC 3 GLB ve küçük resimleri → `module-assets/`.
5. **Derleyin ve çalıştırın:** `npm run dev`. Araçlar ▸ Modül Yöneticisi durumu, sürümü,
   yetenekleri ve varsa son hatayı gösterir; ayrıntılar `logs\notreda.log` içindedir.
6. **Doğrulayın:** `npm run verify`. Uçtan uca testler "modül yok" durumunu bekleyen
   denetimler içerir (`Modüller 0/4`); gerçek modüller bağlandığında bu beklentiler
   güncellenmelidir (`tests/e2e/01-*.test.mjs`, `05-*.test.mjs`).
7. **Paketleyin:** `npm run dist`.

Adaptör eklemek için başka hiçbir çekirdek dosyasının değişmesi gerekmez: yükleme sırası
kütüphane → motor → simülasyon → şematik/PCB'dir ve bir adaptörün hatası diğerlerini engellemez.

### Örnek adaptör (bileşen kütüphanesi)

```ts
// src/integration/adapters/components.adapter.ts
import type { NotredaModule } from '../moduleTypes';
import type { ComponentDefinition } from '../../shared/contract/types';
import { CONTRACT_VERSION } from '../../shared/contract/version';
import * as library from '@notreda/components';          // PC 3 paketi

const adapter: NotredaModule<'@notreda/components'> = {
  manifest: {
    id: '@notreda/components',
    version: library.VERSION,
    contractVersion: CONTRACT_VERSION,
    capabilities: ['components.library', 'components.models', 'components.thumbnails'],
  },
  async activate(context) {
    const raw = await library.loadCatalog();              // modülün kendi biçimi
    const definitions: ComponentDefinition[] = raw.map(toContractDefinition); // eşleme burada
    context.logger.info(`catalog loaded: ${definitions.length}`);
    return { listDefinitions: () => definitions };
  },
};
export default adapter;
```

## 7. Modüller için teknik kısıtlar

| Konu | Kural |
| --- | --- |
| CSP | Satır içi `<script>`/`<style>` ve `eval` yasak. Stil için CSS dosyası veya CSSOM (`element.style.x = …`) kullanın. WASM ve `blob:` worker serbest |
| Ağ | Yok. Tüm varlıklar pakette olmalı; uzak URL istekleri iptal edilir |
| Node.js | Arayüz sürecinde yok. Dosya erişimi gerekiyorsa çekirdekten yeni bir IPC işlevi istenir |
| DOM | Yalnızca verilen `container` içinde çalışın; `document.body` veya genel stilleri değiştirmeyin. Çekirdek sınıfları `nl-` önekini kullanır |
| Boyut | Konteyner boyutunu `ResizeObserver` ile izleyin |
| Kaynak | `dispose()` sonrası çizim döngüsü, worker, WebGL bağlamı ve dinleyici kalmamalı |
| Dil | Varsayılan Türkçe; `context.locale` ile takip edin |
| Tema | `--nl-*` CSS değişkenleri (`src/styles/tokens.css`) kullanılabilir |

## 8. Hazır olan / entegrasyonda yapılacak olan

**Hazır:** kayıt defteri, yetenek algılama, yaşam döngüsü, zaman aşımı, hata yalıtımı, adaptör
keşfi, modül görünümü barındırma, kütüphane doğrulama ve paneli, simülasyon denetimleri ve
sonuç listesi, varlık protokolü, dışa/içe aktarma kaydı, Modül Yöneticisi. Tümü test
ikizleriyle uçtan uca sınanmıştır (`tests/e2e/04-module-integration.test.mjs`).

**Entegrasyonda yapılacak:** dört adaptörün yazılması; alan/birim eşlemeleri; `pcb.drc`
sonuçlarının tanılama paneline bağlanması; çalışma alanı değişiminde görünümün korunması
(`setActive`) istenirse etkinleştirilmesi; gerçek modüllerle performans ölçümü; modül
varlıklarının paketleme yapılandırmasına eklenmesi; "modül yok" bekleyen testlerin
güncellenmesi.
