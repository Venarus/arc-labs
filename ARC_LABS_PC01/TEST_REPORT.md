# TEST_REPORT — NOTREDA Labs çekirdek uygulaması (PC 1/5)

Bu rapor, bu bilgisayarda **gerçekten çalıştırılan** denetimlerin sonuçlarını içerir. Sayılar
`tests/results/` klasöründeki ham sonuç dosyalarından alınmıştır. Çalıştırılamayan veya
yapılmayan sınamalar, nedenleriyle birlikte [§8](#8-çalıştırılmayan-sınamalar-ve-nedenleri)'de listelenmiştir.

## 1. Özet

| Denetim | Sonuç | Süre | Ham sonuç |
| --- | --- | --- | --- |
| TypeScript `strict` tip denetimi (ana süreç, arayüz, testler) | **0 hata** | — | `npm run typecheck` |
| Sözleşme dosyalarının kaynakla eşitliği | **güncel** (15 dosya) | — | `npm run contracts:check` |
| Birim / bütünleşim testleri (Vitest 10 dosya) | **150 / 150 geçti**, 0 başarısız | ≈ 4,0 s | `tests/results/unit-results.json` |
| Şema doğrulayıcı fark testi (Ajv'ye karşı) | **9.390 mutant, 0 uyuşmazlık** | (birim testlerinin içinde) | `tests/results/contract-mutation-statistics.json` |
| Uçtan uca testler (gerçek Electron uygulaması, 5 dosya) | **44 / 44 geçti**, 0 başarısız, 0 atlanan | 37,1 s | `tests/results/e2e-results.xml`, `tests/results/e2e-output.txt` |
| Üretim derlemesi ve paketleme | **başarılı** | 40 s (paketleme) | `release\win-unpacked`, `release\NOTREDA-Labs-Setup-0.1.0-x64.exe` |
| Paketlenmiş uygulamanın açılması | **açıldı** (elle, [§6](#6-paketlenmiş-uygulama)) | — | `docs/screenshots/00-canli-onizleme.png`, `docs/screenshots/21-canli-onizleme-son-paket.png` |
| Başlatma betikleri: `scripts\baslat.cmd` (`npm start`) ve `npm run dev` (canlı önizleme, HMR) | **çalıştı** (elle, [§6](#6-paketlenmiş-uygulama)) | — | uygulama günlüğü, Vite çıktısı |
| Başlangıç süresi, bellek, CPU ölçümü | ölçüldü (5 çalıştırma) | — | `tests/results/performance.json`, [docs/PERFORMANCE.md](docs/PERFORMANCE.md) |

Son tam doğrulama: 02.12.2026 12:50–12:51, `scripts\dogrula.cmd` (`npm run verify`) çıkış kodu 0:
tip denetimi → sözleşme denetimi → birim testleri → uçtan uca testler. `tests/results/` içindeki
birim ve uçtan uca sonuç dosyaları bu tek koşuya aittir. Aynı kaynaktan ardından başarım ölçümü
(12:52) ve paketleme (12:53) yapılmıştır; paketlenen `app.asar`, bu testlerin sınadığı `dist/`
derlemesiyle bayt bayt aynıdır (§6).

## 2. Test ortamı

| | |
| --- | --- |
| Bilgisayar | 12th Gen Intel(R) Core(TM) i5-12400, 12 mantıksal çekirdek, 7,3 GB RAM, tek ekran 1920 × 1080 |
| İşletim sistemi | Windows 10 Pro x64 (10.0.19045) |
| Çalışma zamanı | Node.js 24.23.0 (taşınabilir, `.tools\node`), npm 11.21.3, Electron 45.6.0 (Chromium 156, Node 24) |
| Test araçları | Vitest 5.1.2, `node:test`, playwright-core 1.65.2, Ajv 8.20.0 (yalnızca testte) |
| Uçtan uca testlerde pencere | Ekran dışında, odaksız, görev çubuğunda görünmez (`NOTREDA_E2E_OFFSCREEN=1`); bilgisayar test sırasında başka işler için kullanılıyordu |
| Profil | Her test dosyası geçici ve boş bir kullanıcı veri klasörüyle başlar; test bitince silinir |

Uçtan uca testler iki derlemeyi kullanır: `dist-e2e/` (yalnızca burada bulunan test kancasıyla)
ve `dist/` (ürün derlemesi; test kancası içermediği ayrıca sınanır).

## 3. İstenen sınama konuları ve kanıtları

| Konu (görev tanımı §11) | Sonuç | Kanıt |
| --- | --- | --- |
| Uygulama başlangıcı | ✔ | E2E 01 *starts on the Turkish welcome screen*; E2E 05 *the product build starts without the test hook…*; paketlenmiş uygulama elle açıldı (§6) |
| Türkçe arayüz | ✔ | E2E 01 (karşılama, menü çubuğu, araç çubuğu, sekmeler, kategoriler Türkçe metinle doğrulanır); birim *contains the labels required by the product specification*, *keeps every catalog in sync with the Turkish catalog* |
| Çalışma alanı gezinmesi | ✔ | E2E 01 *navigates between the five workspaces and marks missing modules honestly* |
| Daraltılabilir paneller | ✔ | E2E 01 *collapses and restores every panel; diagnostics stay collapsed by default* |
| Proje oluşturma | ✔ | E2E 01 *creates a new project and shows the engineering workspace*; birim *accepts a freshly created empty project* |
| Proje kaydetme ve yükleme | ✔ | E2E 02 *saves with "Farklı Kaydet" atomically and keeps a backup on the next save*, *lists the saved project under recent projects and reloads it unchanged*; birim: atomik yazma (4), proje dosya servisi (10), *round-trips a project without loss* |
| Geri al / yinele altyapısı | ✔ | Birim: `ProjectSession` (8 test); E2E 02 *edits parameters, position and names as undoable commands* |
| Otomatik kaydetme ve kurtarma | ✔ | E2E 03 (5 test; uygulamanın süreç ağacı zorla sonlandırılarak); birim: kurtarma deposu (3) |
| Geçersiz proje dosyaları | ✔ | Birim: 6 bozuk dosya türü + 11 ret durumu, her biri kendi hata koduyla; E2E 02 *refuses corrupted or unsupported files without modifying them* (dosyaların bayt bayt değişmediği denetlenir), *opens files with dangling references and lists every problem in Turkish* |
| Modül kaydı | ✔ (test ikizleriyle) | Birim: kayıt defteri (19) + adaptör keşfi (3); E2E 04 (8 test) |
| Eksik modül davranışı | ✔ | E2E 01: simülasyon denetimleri devre dışı, kütüphane boş ve açıklamalı, dört çalışma alanında "modül yok" bildirimi, durum çubuğu `Modüller 0/4`; birim *starts with all four modules unavailable*, *does nothing when no adapter exists* |
| Paylaşılan veri sözleşmesi doğrulaması | ✔ | Birim: sözleşme şemaları (19) + fark testi; E2E 04 *a component library is validated against the contract…*, *the host hands a contract-conformant request to the module…* |
| Güvenlik yapılandırması | ✔ | Birim: güvenlik (8), veri klasörü seçimi (4); E2E 05: korumalı alan, CSP, ağ koruması, protokol, IPC, günlük ve veri klasörü, gezinme engeli (7 test). Ayrıntı: [docs/SECURITY.md](docs/SECURITY.md) |
| Duyarlı masaüstü yerleşimi | ✔ (4 boyut) | E2E 05 *the layout adapts to common desktop sizes and keeps the workspace dominant*: en küçük pencere, 1366 × 768, 1600 × 900, 1920 × 1040 — taşma yok, sekmeler araç gruplarıyla çakışmıyor, çalışma alanı genişliğin en az %55'i |

## 4. Birim ve bütünleşim testleri

Çalıştırma: `npm test` · Ortam: Node (Electron gerekmez) · Sonuç: **150 / 150**

| Dosya | Test | Geçti | Başarısız | Süre | Kapsam |
| --- | --- | --- | --- | --- | --- |
| `tests/unit/appPaths.test.ts` | 4 | 4 | 0 | 11 ms | Uygulama veri klasörünün seçimi: geliştirme, `NOTREDA_USER_DATA_DIR`, kurulu ürün; standart profil klasörünün gereksiz yere oluşturulmaması |
| `tests/unit/commands.session.test.ts` | 14 | 14 | 0 | 108 ms | Komutlar (değişmezlik, doğrulama, toplu işlem) ve `ProjectSession`: geri al/yinele, birleştirme, geçmiş sınırı, kirli durum |
| `tests/unit/connectivity.test.ts` | 13 | 13 | 0 | 139 ms | Tek yetkili bağlantı modeli: ağ oluşturma/birleştirme/bölme, pin ayırma, bileşen silme, breadboard iç bağlantıları, 400 rastgele işlemde değişmezler |
| `tests/unit/contract.schemas.test.ts` | 19 | 19 | 0 | 3308 ms | 12 varlığın JSON şemaları, örneklerin kabulü, Ajv ile fark testi, güvensiz varlık yolları, `contracts/` eşitliği |
| `tests/unit/main.services.test.ts` | 28 | 28 | 0 | 553 ms | Atomik yazma, proje dosya servisi (6 bozuk dosya türü), son projeler, kurtarma deposu, ayar deposu, günlük, yol güvenliği, belge tutamaçları, örnekler |
| `tests/unit/moduleRegistry.test.ts` | 22 | 22 | 0 | 69 ms | Modül kaydı, ret nedenleri, uyumsuz sözleşme, etkinleştirme hatası/zaman aşımı, eksik API, çalışma zamanı hata yalıtımı, adaptör keşfi |
| `tests/unit/public-api.test.ts` | 3 | 3 | 0 | 14 ms | `@notreda/core` genel giriş noktası, yalnızca genel tiplerle modül yazılabilmesi, sabit sürümler ve kilit dosyası |
| `tests/unit/security.settings.test.ts` | 10 | 10 | 0 | 33 ms | CSP, gezinme/ağ korumaları, Electron güvenlik yapılandırmasının kaynak denetimi, ayarların temizlenmesi |
| `tests/unit/serialization.test.ts` | 24 | 24 | 0 | 131 ms | Sürümlü serileştirme, belirlenimci çıktı, 11 ret durumu, sarkan başvurular, geçiş zinciri, içe/dışa aktarma, simülasyon isteği üretimi |
| `tests/unit/units.i18n.test.ts` | 13 | 13 | 0 | 109 ms | SI birim biçimleme/ayrıştırma, Türkçe varsayılan dil, zorunlu etiketler, katalog eşitliği, küçük yardımcılar |

### Şema doğrulayıcı fark testi

Uygulama, içerik güvenlik politikasıyla uyumlu (kod üretmeyen) kendi JSON Schema
doğrulayıcısını kullanır. Standartla uyumu şu yöntemle sınanır: her örnek belgenin her
değeri sistematik olarak bozulur (silme, tür değiştirme, sınır dışı değer, fazladan alan…)
ve her mutant hem bu doğrulayıcıya hem de Ajv'ye (strict, draft 2020-12) verilir. İki
doğrulayıcının kararı her mutantta aynı olmalıdır.

| Örnek belge | Mutant | İkisi de reddetti | İkisi de kabul etti | Uyuşmazlık |
| --- | --- | --- | --- | --- |
| `contracts/examples/project.example.json` | 2.559 | 2.127 | 432 | 0 |
| `contracts/examples/component-definition.example.json` | 371 | 281 | 90 | 0 |
| `contracts/examples/simulation-request.example.json` | 1.368 | 1.124 | 244 | 0 |
| `contracts/examples/simulation-result.example.json` | 191 | 171 | 20 | 0 |
| `assets/samples/led-resistor.notreda` | 2.559 | 2.127 | 432 | 0 |
| `assets/samples/rc-lowpass.notreda` | 2.342 | 1.968 | 374 | 0 |
| **Toplam** | **9.390** | **7.798** | **1.592** | **0** |

"İkisi de kabul etti" satırları, bozulduğu hâlde şemaya göre hâlâ geçerli kalan mutantlardır
(ör. isteğe bağlı bir alanın silinmesi).

### Test listesi

<details><summary><code>tests/unit/appPaths.test.ts</code> — 4/4 geçti</summary>

- **application paths**
  - ✔ keeps development data inside the project folder and never asks for the standard profile folder
  - ✔ uses the folder given by NOTREDA_USER_DATA_DIR in development and in the packaged application
  - ✔ ignores a relative override instead of writing next to the working directory
  - ✔ uses the standard per-user folder only for the installed product

</details>

<details><summary><code>tests/unit/commands.session.test.ts</code> — 14/14 geçti</summary>

- **project commands**
  - ✔ never mutates the input document
  - ✔ returns the same reference for no-op commands
  - ✔ validates parameters against the component definition
  - ✔ rejects invalid commands with COMMAND_INVALID
  - ✔ adds a library component and embeds its definition snapshot once
  - ✔ applies batches atomically
- **project session (undo/redo, dirty state)**
  - ✔ tracks undo, redo and labels
  - ✔ clears the redo stack after a new change
  - ✔ is clean again after undoing back to the saved document
  - ✔ marks recovered documents as unsaved
  - ✔ coalesces rapid edits with the same key into one undo step
  - ✔ limits the history depth
  - ✔ leaves document and history untouched when a command is invalid
  - ✔ notifies subscribers and exposes stable snapshots

</details>

<details><summary><code>tests/unit/connectivity.test.ts</code> — 13/13 geçti</summary>

- **authoritative connectivity model**
  - ✔ creates a net and a wire that reference component and pin ids only
  - ✔ extends an existing net instead of creating a second one
  - ✔ merges two nets and keeps ground/power identity over signal nets
  - ✔ rejects impossible connections without changing the document
  - ✔ splits a net when the bridging wire is removed
  - ✔ drops isolated pins and deletes the net with its last wire
  - ✔ disconnects a single pin from a star net
  - ✔ removes a component together with its wires, symbols and footprints
  - ✔ honours internal connections of a breadboard
  - ✔ describes the connections of a component for the properties panel
  - ✔ names nets and references deterministically
  - ✔ caches the lookup index per immutable document
  - ✔ keeps every invariant under 400 random connect/disconnect operations

</details>

<details><summary><code>tests/unit/contract.schemas.test.ts</code> — 19/19 geçti</summary>

- **shared contract schemas**
  - ✔ publishes one schema for each of the twelve shared entities
  - ✔ compiles every schema in Ajv strict mode (standards-compliant draft 2020-12)
  - ✔ accepts the Project example contracts/examples/project.example.json with both validators
  - ✔ accepts the ComponentDefinition example contracts/examples/component-definition.example.json with both validators
  - ✔ accepts the SimulationRequest example contracts/examples/simulation-request.example.json with both validators
  - ✔ accepts the SimulationResult example contracts/examples/simulation-result.example.json with both validators
  - ✔ accepts the Project example assets/samples/led-resistor.notreda with both validators
  - ✔ accepts the Project example assets/samples/rc-lowpass.notreda with both validators
  - ✔ accepts a freshly created empty project
  - ✔ agrees with Ajv on every systematic mutation of the Project example contracts/examples/project.example.json
  - ✔ agrees with Ajv on every systematic mutation of the ComponentDefinition example contracts/examples/component-definition.example.json
  - ✔ agrees with Ajv on every systematic mutation of the SimulationRequest example contracts/examples/simulation-request.example.json
  - ✔ agrees with Ajv on every systematic mutation of the SimulationResult example contracts/examples/simulation-result.example.json
  - ✔ agrees with Ajv on every systematic mutation of the Project example assets/samples/led-resistor.notreda
  - ✔ agrees with Ajv on every systematic mutation of the Project example assets/samples/rc-lowpass.notreda
  - ✔ rejects unsafe asset paths at schema level
  - ✔ reports JSON pointers and keywords for violations
  - ✔ treats undefined properties as absent and rejects non-finite numbers
  - ✔ keeps contracts/schemas/*.json in sync with the TypeScript source

</details>

<details><summary><code>tests/unit/main.services.test.ts</code> — 28/28 geçti</summary>

- **atomic file writing**
  - ✔ writes new files and replaces existing ones without leaving temporary files
  - ✔ keeps the previous version as .bak when requested
  - ✔ leaves the original untouched when the operation fails before the replace step
  - ✔ reports a structured error when the folder does not exist
- **project file service**
  - ✔ saves and loads a project, stamping metadata
  - ✔ never writes an invalid document and never touches the existing file
  - ✔ handles a corrupted project safely: truncated file
  - ✔ handles a corrupted project safely: random bytes
  - ✔ handles a corrupted project safely: empty file
  - ✔ handles a corrupted project safely: another JSON document
  - ✔ handles a corrupted project safely: a future schema
  - ✔ handles a corrupted project safely: a damaged field
  - ✔ reports missing, oversized and non-file paths
  - ✔ normalizes the project extension
- **recent projects**
  - ✔ orders by last use, limits the list and survives a corrupted store
- **recovery store**
  - ✔ writes, lists, reads and discards snapshots
  - ✔ skips damaged snapshots and reports them precisely
  - ✔ keeps only the newest snapshots
- **settings store**
  - ✔ returns defaults, persists updates and clamps values
  - ✔ moves a corrupted settings file aside and continues with defaults
- **file logger**
  - ✔ writes redacted single-line entries and honours the minimum level
  - ✔ rotates log files by size and keeps a bounded number of them
- **path safety**
  - ✔ resolves only paths that stay inside the root
  - ✔ requires the file to exist inside the real root
  - ✔ produces safe Windows file names
- **document handles and bundled samples**
  - ✔ issues unguessable handles that map to paths
  - ✔ lists the bundled samples and opens them as independent copies
  - ✔ ignores a sample index that tries to escape its folder

</details>

<details><summary><code>tests/unit/moduleRegistry.test.ts</code> — 22/22 geçti</summary>

- **module registry**
  - ✔ starts with all four modules unavailable
  - ✔ registers, activates and exposes capabilities and the API
  - ✔ rejects a non-object
  - ✔ rejects a missing manifest
  - ✔ rejects an unknown module id
  - ✔ rejects a missing activate()
  - ✔ rejects an invalid version
  - ✔ rejects a newer contract
  - ✔ rejects another major contract
  - ✔ rejects a foreign capability
  - ✔ rejects malformed capabilities
  - ✔ shows incompatible modules as incompatible and never activates them
  - ✔ refuses duplicate registration of a live module
  - ✔ isolates a module whose activate() throws
  - ✔ times out modules that never finish activating
  - ✔ rejects APIs that lack functions required by the declared capabilities
  - ✔ catches runtime faults of module calls and keeps the host alive
  - ✔ deactivates, withdraws capabilities and tolerates failing deactivate()
  - ✔ survives failing subscribers and observers
- **adapter discovery**
  - ✔ maps adapter file names to module ids
  - ✔ does nothing when no adapter exists (independent PC 1 build)
  - ✔ loads adapters lazily, in dependency order, and isolates failures

</details>

<details><summary><code>tests/unit/public-api.test.ts</code> — 3/3 geçti</summary>

- **@notreda/core public entry point**
  - ✔ exports the contract, the validators, the connectivity model and the module registry
  - ✔ lets a module be written against the public types only
  - ✔ declares exact dependency versions, a lockfile and a documented package entry

</details>

<details><summary><code>tests/unit/security.settings.test.ts</code> — 10/10 geçti</summary>

- **content security policy**
  - ✔ is strict in production
  - ✔ relaxes only what the development server needs
- **navigation and network guards**
  - ✔ accepts only the application origin (and the dev server in development)
  - ✔ blocks every request that would leave the computer
  - ✔ accepts only loopback http URLs as development server
- **Electron security configuration (source audit)**
  - ✔ creates the window with an isolated, sandboxed renderer
  - ✔ exposes a narrow bridge and never leaks ipcRenderer
  - ✔ verifies the sender of every IPC message and contains no telemetry endpoints
- **application settings**
  - ✔ sanitizes arbitrary input into valid settings
  - ✔ merges partial patches without losing unrelated values

</details>

<details><summary><code>tests/unit/serialization.test.ts</code> — 24/24 geçti</summary>

- **versioned project serialization**
  - ✔ round-trips a project without loss
  - ✔ is deterministic, UTF-8 friendly and uses a fixed key order
  - ✔ contains no absolute paths or machine-specific data
  - ✔ accepts a byte order mark and rejects prototype keys
  - ✔ rejects truncated JSON with a specific error code
  - ✔ rejects binary garbage with a specific error code
  - ✔ rejects empty file with a specific error code
  - ✔ rejects array root with a specific error code
  - ✔ rejects scalar root with a specific error code
  - ✔ rejects missing version with a specific error code
  - ✔ rejects malformed version with a specific error code
  - ✔ rejects newer minor version with a specific error code
  - ✔ rejects newer major version with a specific error code
  - ✔ rejects older version without migration with a specific error code
  - ✔ rejects schema violation with a specific error code
  - ✔ lists schema violations with JSON pointers
  - ✔ refuses documents with duplicate identifiers
  - ✔ opens documents with dangling references and reports them
  - ✔ migrates older documents through a chain of migrations
  - ✔ detects forbidden keys in in-memory documents
- **import / export infrastructure**
  - ✔ exports a neutral netlist that mirrors the connectivity model
  - ✔ exports a bill of materials as CSV
  - ✔ registers formats per source and imports copies with a new project id
  - ✔ builds schema-valid simulation requests from the connectivity model

</details>

<details><summary><code>tests/unit/units.i18n.test.ts</code> — 13/13 geçti</summary>

- **SI units**
  - ✔ formats base-SI values with engineering prefixes in the Turkish locale
  - ✔ parses engineering notation into base units
  - ✔ rejects malformed input instead of guessing
  - ✔ round-trips representative values
  - ✔ formats plain numbers and byte counts
- **localization**
  - ✔ uses Turkish as the default language
  - ✔ contains the labels required by the product specification
  - ✔ keeps every catalog in sync with the Turkish catalog
  - ✔ has a message for every error code, validation code, module and pin type
  - ✔ interpolates parameters, switches language and falls back gracefully
- **small utilities**
  - ✔ creates unique, schema-valid identifiers
  - ✔ compares semantic versions and contract compatibility
  - ✔ notifies store subscribers only for real changes

</details>

## 5. Uçtan uca testler

Çalıştırma: `npm run test:e2e` · Sürücü: playwright-core, gerçek Electron süreci · Sonuç:
**44 / 44**, toplam 37,1 s

| Dosya | Test | Geçti | Başarısız | Süre | Kapsam |
| --- | --- | --- | --- | --- | --- |
| `tests/e2e/01-startup-navigation.test.mjs` | 12 | 12 | 0 | 5,1 s | Başlangıç, Türkçe arayüz, menüler, araç çubuğu, beş çalışma alanı, kütüphane paneli, daraltılabilir paneller, görünüm denetimleri, durum çubuğu, ayarlar, yardım |
| `tests/e2e/02-project-lifecycle.test.mjs` | 10 | 10 | 0 | 5,6 s | Örnek açma, özellik düzenleme, geri al/yinele, atomik kayıt + `.bak`, son projeler, bozuk dosyalar, sarkan başvurular, kaydedilmemiş değişiklik uyarısı, worker doğrulaması, içe/dışa aktarma, komut satırı ve ikinci örnek |
| `tests/e2e/03-autosave-recovery.test.mjs` | 5 | 5 | 0 | 16,7 s | Otomatik kaydetme zamanlayıcısı, süreç ağacı öldürüldükten sonra kurtarma, kayıtla kopyanın silinmesi, proje dosyasına otomatik kayıt, kopyanın atılması |
| `tests/e2e/04-module-integration.test.mjs` | 8 | 8 | 0 | 3,4 s | Test ikizleriyle modül kaydı: simülasyon, bileşen kütüphanesi, 3D motoru, şematik/PCB; hata yalıtımı, uyumsuz sözleşme, devre dışı bırakma |
| `tests/e2e/05-security-layout.test.mjs` | 9 | 9 | 0 | 4,2 s | Korumalı alan, CSP, ağ koruması, uygulama protokolü, IPC doğrulaması, günlük, pencere boyutları, üretim derlemesi, gezinme engeli |

01, 02 ve 04 numaralı dosyaların son testi, koşu boyunca arayüz konsoluna beklenmeyen hata
yazılmadığını doğrular; ürün derlemesi testi (05) aynı denetimi kendi uygulama örneği için yapar.

### Test ikizleri hakkında

PC 2–5 modülleri bu bilgisayarda yoktur. Modül kayıt altyapısı, `tests/e2e/04-module-integration.test.mjs`
içinde tanımlanan ve yalnızca test derlemesindeki (`dist-e2e`) kanca üzerinden kaydedilen
**test ikizleriyle** sınanmıştır. Bu ikizler ürünün parçası değildir, hiçbir gerçek işlev
sağlamaz (ör. simülasyon ikizi hesap yapmaz; ağ sırasına göre üretilmiş sentetik değerler
döndürür) ve ürün derlemesinde bulunmaz; bu son nokta *the product build starts without the
test hook…* testiyle denetlenir. 14 ve 15 numaralı ekran görüntüleri bu ikizlerle alınmıştır ve gerçek
modülleri **göstermez**.

### Test listesi

<details><summary><code>tests/e2e/01-startup-navigation.test.mjs</code> — 12/12 geçti</summary>

- ✔ starts on the Turkish welcome screen (786 ms)
- ✔ creates a new project and shows the engineering workspace (457 ms)
- ✔ offers the compact Turkish menu bar (152 ms)
- ✔ provides labelled toolbar controls and keeps simulation controls disabled (32 ms)
- ✔ navigates between the five workspaces and marks missing modules honestly (266 ms)
- ✔ shows the organized component library without inventing components (67 ms)
- ✔ collapses and restores every panel; diagnostics stay collapsed by default (401 ms)
- ✔ keeps the 3D workspace dominant and offers camera, selection and fullscreen controls (443 ms)
- ✔ reports real status information only (20 ms)
- ✔ opens settings, switches the interface language and persists the choice (1149 ms)
- ✔ shows help, shortcuts, module manager and about with real version data (1319 ms)
- ✔ finishes without console errors (0 ms)

</details>

<details><summary><code>tests/e2e/02-project-lifecycle.test.mjs</code> — 10/10 geçti</summary>

- ✔ opens a sample circuit and shows only properties relevant to the selection (909 ms)
- ✔ edits parameters, position and names as undoable commands (470 ms)
- ✔ saves with "Farklı Kaydet" atomically and keeps a backup on the next save (222 ms)
- ✔ lists the saved project under recent projects and reloads it unchanged (229 ms)
- ✔ refuses corrupted or unsupported files without modifying them (1028 ms)
- ✔ opens files with dangling references and lists every problem in Turkish (360 ms)
- ✔ asks before discarding unsaved changes - on close and on window close (408 ms)
- ✔ validates in a background worker, exports and imports (434 ms)
- ✔ opens a project passed on the command line and hands files over to the running instance (1508 ms)
- ✔ finishes without console errors (0 ms)

</details>

<details><summary><code>tests/e2e/03-autosave-recovery.test.mjs</code> — 5/5 geçti</summary>

- ✔ the autosave timer writes a recovery snapshot of unsaved work (10387 ms)
- ✔ after an unclean exit the snapshot is offered and restores the work (2257 ms)
- ✔ saving removes the snapshot (45 ms)
- ✔ autosave can keep the saved project file up to date when enabled (111 ms)
- ✔ a discarded snapshot is deleted and not offered again (3931 ms)

</details>

<details><summary><code>tests/e2e/04-module-integration.test.mjs</code> — 8/8 geçti</summary>

- ✔ a simulation module registered later enables the simulation controls (546 ms)
- ✔ the host hands a contract-conformant request to the module and shows only what it reports (287 ms)
- ✔ a component library is validated against the contract before it reaches the interface (285 ms)
- ✔ a 3D engine takes over the viewport and receives the host controls (1259 ms)
- ✔ schematic and PCB workspaces follow the declared capabilities (824 ms)
- ✔ a failing or incompatible module is isolated and reported (161 ms)
- ✔ deactivating a module withdraws its functions again (52 ms)
- ✔ finishes without unexpected console errors (0 ms)

</details>

<details><summary><code>tests/e2e/05-security-layout.test.mjs</code> — 9/9 geçti</summary>

- ✔ the renderer is sandboxed, isolated and has no Node.js access (506 ms)
- ✔ a strict Content Security Policy is delivered and enforced (133 ms)
- ✔ no request can leave the computer and no window can be opened (19 ms)
- ✔ the application protocol serves only files of the application (20 ms)
- ✔ IPC payloads are validated and paths never come from the renderer (12 ms)
- ✔ blocked attempts are written to the local log; user data stays in the chosen folder (311 ms)
- ✔ the layout adapts to common desktop sizes and keeps the workspace dominant (1193 ms)
- ✔ the product build starts without the test hook and behaves the same (994 ms)
- ✔ navigation away from the application is blocked (977 ms)

</details>

## 6. Paketlenmiş uygulama

Paketlenmiş yürütülebilir dosya otomasyonla sürülemez: güvenlik sigortaları (fuses) hata
ayıklama bağlantısını (`--inspect`, uzaktan denetim) bilerek kapatır. Bu nedenle şu
denetimler yapılmıştır:

| Denetim | Sonuç |
| --- | --- |
| `app.asar` içeriği ile sınanan `dist/` derlemesinin karşılaştırılması (SHA-256) | 15 dosyanın 14'ü bayt bayt aynı; tek fark, electron-builder'ın sadeleştirdiği `package.json` |
| Pakette `node_modules` veya kaynak haritası | Yok |
| Yeniden üretilebilirlik | Aynı kaynaktan yapılan iki ayrı paketleme koşusu 79 dosyanın tamamında (yürütülebilir dosya dâhil) bayt bayt aynı çıktı verdi (bir önceki derlemede denetlendi) |
| Paketleme günlüğü | ASAR bütünlük kaynağı yazıldı, sigortalar uygulandı, `afterPack` kancası örnek uygulamayı kaldırdı; imzalama atlandı (sertifika yok) |
| Canlı önizleme: paketlenmiş uygulama kullanıcının ekranında açıldı (12:21, bir önceki paket, ayrı veri klasörüyle) | Günlük: `packaged=true`, *Window ready after 387 ms*, *Renderer ready*; 4 süreç; pencere ve yerel başlık düğmeleri doğru çizildi ([ekran görüntüsü](docs/screenshots/00-canli-onizleme.png)). Kullanıcı uygulamayı yaklaşık dört dakika kullanıp kapattı; günlükte hata yok, kapanış temiz (*Application exiting*) |
| Son paketin açılışı (13:03, teslim edilen `.exe`; kullanıcıyı bölmemek için görüntülenmeyen ayrı bir Windows masaüstünde) | Günlük: `packaged=true`, *Window ready after 829 ms*, *Renderer ready*; 4 süreç; `%APPDATA%\NOTREDA Labs` oluşmadı |
| Son paketle canlı önizleme (13:06, kullanıcının ekranında, aynı veri klasörüyle) | Günlük: `packaged=true`, *Window ready after 246 ms*, *Renderer ready*; 4 süreç; `%APPDATA%\NOTREDA Labs` oluşmadı. Kullanıcı örnek devreyi açıp bir ağ seçtiğinde pencere, yerel başlık düğmeleri ve özellikler paneli doğru çizildi ([ekran görüntüsü](docs/screenshots/21-canli-onizleme-son-paket.png)). Uygulama yaklaşık bir dakika sonra kullanıcı tarafından kapatıldı; iki önizleme oturumunun günlüğünde uyarı veya hata yok |
| Lisans dosyaları | `LICENSE.electron.txt`, `LICENSES.chromium.html`, `resources\licenses\THIRD_PARTY_NOTICES.txt` pakette |

Teslim edilen ikililerin SHA-256 özetleri:

| Dosya | Boyut | SHA-256 |
| --- | --- | --- |
| `release\NOTREDA-Labs-Setup-0.1.0-x64.exe` | 121,671,812 bayt | `1197cc45b81c0a853b260e11925ce331dd0ac25e6b1fba754d1041cc8284e661` |
| `release\win-unpacked\NOTREDA Labs.exe` | 250,130,432 bayt | `0b363143dbbc305b97b33c0cfb6fd0746a78b6a134a05f8dbcc7d29c98355392` |
| `release\win-unpacked\resources\app.asar` | 862,028 bayt | `4cbad781d76d49230a8805cdaace96570f9c47553a3e32cb2aea5c61764f4458` |

Kurulum dosyası (`NOTREDA-Labs-Setup-0.1.0-x64.exe`) üretilmiş ancak **çalıştırılmamıştır** (§8).

### Başlatma betikleri (elle denetim)

| Betik | Nasıl denetlendi | Sonuç |
| --- | --- | --- |
| `scripts\baslat.cmd` → `npm start` | Sistem `PATH`'inde Node.js yokken çalıştırıldı (pencere ekran dışında) | Taşınabilir Node.js bulundu; günlük: *Window ready after 243 ms*, *Renderer ready* |
| `npm run dev` (`scripts\gelistirme.cmd` bunu çağırır) | Ekran dışında başlatıldı; çalışırken bir stil dosyası değiştirilip geri alındı | Vite sunucusu `http://127.0.0.1:5317/`; günlük: *Renderer ready*; Vite her değişiklikte `hmr update` bildirdi |
| `scripts\dogrula.cmd` → `npm run verify` | Sistem `PATH`'inde Node.js yokken çalıştırıldı (son tam doğrulama, §1) | Çıkış kodu 0 |

İlk iki denetim, veri klasörü düzeltmesinden (§7, son satır) önceki derlemeyle yapılmıştır; betikler o
zamandan beri değişmemiştir.

## 7. Sınama sırasında bulunan ve düzeltilen hatalar

| Bulgu | Nasıl bulundu | Düzeltme |
| --- | --- | --- |
| Uygulama protokolü (`notreda://app/`) dosyaları sunarken uygulamanın kendi çevrimdışı ağ korumasına takılıyordu | Uçtan uca testler | İşleyici dosyaları ağ katmanı yerine doğrudan dosya sisteminden akışla okuyor |
| Onayla-yaz alanları (`CommitField`) odaklanır odaklanmaz yazılan tuşları ve geçersiz taslak değerleri kaybedebiliyordu | Uçtan uca testler | Odakta metin seçimi eşzamanlı uygulanıyor; reddedilen taslak alanda "geçersiz" durumunda kalıyor |
| En küçük pencere genişliğinde ortadaki proje başlığı menülerin üzerine biniyordu | Uçtan uca testler (yerleşim) | Başlık çubuğu ızgara yerleşimine alındı |
| Gizli başlık çubuklu pencerede istenen pencere boyutu ile içerik boyutu birbirini tutmuyordu | Uçtan uca testler (yerleşim) | Üründe değil test düzeneğinde: boyut, içerik ölçülerek yinelemeli ayarlanıyor |
| Paket, Electron'un örnek uygulamasını (`default_app.asar`) ve sürüm işaret dosyasını içeriyordu | Paket içeriğinin gözden geçirilmesi | `scripts/after-pack.cjs` kancası eklendi; paket ve kurulum dosyası yeniden üretildi |
| Veri klasörü başka yere yönlendirildiğinde bile (geliştirme, testler, taşınabilir kullanım) `%APPDATA%\NOTREDA Labs` adında boş bir klasör oluşuyordu | Proje klasörü dışına yazılanların gözden geçirilmesi | Standart klasör artık yalnızca gerçekten kullanılacaksa sorulur; 4 birim testi ve bir uçtan uca denetim eklendi. Denetimin eski derlemede başarısız, yeni derlemede başarılı olduğu görüldü |

## 8. Çalıştırılmayan sınamalar ve nedenleri

| Sınama | Neden yapılmadı | Yerine ne yapıldı |
| --- | --- | --- |
| Kurulum dosyasının çalıştırılması (kurulum, kaldırma, kısayollar, `.notreda` dosya ilişkilendirmesi) | Sisteme yazılım kurmak ve kayıt defterini değiştirmek açık onay gerektirir | Kurulum dosyası üretildi; içine giren klasör denetlendi (§6) |
| Paketlenmiş `.exe` üzerinde otomatik uçtan uca test | Sigortalar hata ayıklama bağlantısını kapatır | Aynı derleme paketlenmeden sınandı; paket içeriği bayt düzeyinde karşılaştırıldı; uygulama elle açıldı |
| İşletim sistemi düzeyinde tam ekran geçişi | Test pencereleri ekran dışındadır; bu kipte `setFullScreen` çağrısı bilerek atlanır | Uygulama içi tam ekran çalışma alanı (çubukların gizlenmesi, `Esc` ile çıkış) ve IPC doğrulaması sınandı |
| Yerel "Aç"/"Farklı Kaydet" pencereleri | Otomasyonla sürülemez; testlerde ana süreçte sabit yanıtlarla değiştirilir | Pencere sonrasındaki tüm dosya akışı gerçek dosyalarla sınandı |
| Dosya Gezgini'nden çift tıklama ile açma | Dosya ilişkilendirmesi kurulum gerektirir | Aynı yol komut satırı bağımsız değişkeni ve ikinci örnek ile sınandı |
| Tam 1024 × 640 içerik boyutu | Bu ekranda gizli başlık çubuklu pencere en küçük boyutta 1040 × 648 içerik verir | Yerleşim 1040 × 648'de sınandı; en küçük pencere sınırının 1024 × 640 olduğu doğrulandı |
| Gerçek modüllerle bütünleşim (PC 2–5) | Modüller teslim edilmedi | Test ikizleriyle kayıt, yetenek, yaşam döngüsü ve hata yalıtımı sınandı |
| Kare hızı, GPU kullanımı, simülasyon doğruluğu | 3D motoru ve simülasyon modülü yok | — |
| Windows 11 | Yalnızca bu Windows 10 bilgisayarı vardı | — |
| Farklı ekran ölçekleme oranları, çoklu ekran | Tek ekranlı tek bilgisayar | Dört pencere boyutu sınandı |
| Kod imzası ve SmartScreen davranışı | Kod imzalama sertifikası yok | — |
| Ekran okuyucu ile erişilebilirlik, uzun süreli çalışma (bellek sızıntısı) | Bu oturumun kapsamına alınmadı | Denetimler durumlarını `aria-*` öznitelikleriyle bildirir ve testler bu öznitelikleri okur; bu, sistematik bir erişilebilirlik denetimi değildir |
| Kod kapsamı (coverage) ölçümü, ESLint | Araçlar kurulmadı | Tek statik denetim TypeScript'tir (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`) |

## 9. Ekran görüntüleri

`00` ve `21` dışındaki tüm görüntüler uçtan uca testler sırasında çalışan uygulamadan alınır ve
her koşuda yenilenir (pencere içeriği; yerel başlık düğmeleri bu görüntülerde yer almaz). `00` ve
`21`, canlı önizleme sırasında ekrandan alınmıştır; sağ alttaki Windows etkinleştirme yazısı
uygulamaya değil işletim sistemine aittir.

| Dosya | Boyut | İçerik |
| --- | --- | --- |
| [`00-canli-onizleme.png`](docs/screenshots/00-canli-onizleme.png) | 1920 × 1050 | Canlı önizleme: paketlenmiş uygulama (`NOTREDA Labs.exe`, 12:22'deki paket) kullanıcının ekranında; işletim sistemi düzeyinde ekran görüntüsü, yerel pencere düğmeleri görünür |
| [`01-karsilama-ekrani.png`](docs/screenshots/01-karsilama-ekrani.png) | 1440 × 900 | Karşılama ekranı: Yeni Proje, Proje Aç, Son Projeler, Örnek Devreler, Ayarlar, Yardım, modül durumu |
| [`02-yeni-proje-penceresi.png`](docs/screenshots/02-yeni-proje-penceresi.png) | 1440 × 900 | Yeni proje penceresi |
| [`03-calisma-alani-bos-proje.png`](docs/screenshots/03-calisma-alani-bos-proje.png) | 1440 × 900 | Boş projeyle mühendislik çalışma alanı |
| [`04-dosya-menusu.png`](docs/screenshots/04-dosya-menusu.png) | 1440 × 900 | Dosya menüsü |
| [`05-sematik-modul-yok.png`](docs/screenshots/05-sematik-modul-yok.png) | 1440 × 900 | Şematik çalışma alanı — modül yokken gösterilen açık bildirim |
| [`06-tanilama-paneli-acik.png`](docs/screenshots/06-tanilama-paneli-acik.png) | 1440 × 900 | Tanılama paneli açık (Mesajlar/Hatalar/Uyarılar/Simülasyon Sonuçları) |
| [`07-tam-ekran-calisma-alani.png`](docs/screenshots/07-tam-ekran-calisma-alani.png) | 1440 × 900 | Tam ekran çalışma alanı kipi |
| [`08-ayarlar.png`](docs/screenshots/08-ayarlar.png) | 1440 × 900 | Ayarlar penceresi |
| [`09-modul-yoneticisi.png`](docs/screenshots/09-modul-yoneticisi.png) | 1440 × 900 | Modül Yöneticisi — dört modül "Yüklü değil" |
| [`10-ornek-devre-bilesen-ozellikleri.png`](docs/screenshots/10-ornek-devre-bilesen-ozellikleri.png) | 1440 × 900 | Örnek devre açık, R1 seçili: özellikler, pinler ve bağlantılar |
| [`11-karsilama-son-projeler.png`](docs/screenshots/11-karsilama-son-projeler.png) | 1440 × 900 | Karşılama ekranında son projeler |
| [`12-bozuk-dosya-hata-penceresi.png`](docs/screenshots/12-bozuk-dosya-hata-penceresi.png) | 1440 × 900 | Bozuk dosya açılmaya çalışıldığında hata penceresi |
| [`13-otomatik-kurtarma.png`](docs/screenshots/13-otomatik-kurtarma.png) | 1366 × 768 | Temiz olmayan kapanıştan sonra kurtarma penceresi |
| [`14-test-ikizleri-kayitli-modul-yoneticisi.png`](docs/screenshots/14-test-ikizleri-kayitli-modul-yoneticisi.png) | 1440 × 900 | **Test ikizleri** kayıtlıyken Modül Yöneticisi (gerçek modül değildir) |
| [`15-test-ikizi-motor-baglandi.png`](docs/screenshots/15-test-ikizi-motor-baglandi.png) | 1440 × 900 | **Test ikizi** görünümü 3D alanını devralmış (gerçek 3D motoru değildir) |
| [`16-yerlesim-en-kucuk-pencere.png`](docs/screenshots/16-yerlesim-en-kucuk-pencere.png) | 1040 × 648 | En küçük pencere (içerik 1040 × 648) |
| [`17-yerlesim-1366x768.png`](docs/screenshots/17-yerlesim-1366x768.png) | 1366 × 768 | 1366 × 768 |
| [`18-yerlesim-1600x900.png`](docs/screenshots/18-yerlesim-1600x900.png) | 1600 × 900 | 1600 × 900 |
| [`19-yerlesim-1920x1040.png`](docs/screenshots/19-yerlesim-1920x1040.png) | 1920 × 1040 | 1920 × 1040 |
| [`20-urun-derlemesi.png`](docs/screenshots/20-urun-derlemesi.png) | 1366 × 768 | Üretim derlemesi (test kancası olmadan) |
| [`21-canli-onizleme-son-paket.png`](docs/screenshots/21-canli-onizleme-son-paket.png) | 1920 × 1050 | Canlı önizleme: teslim edilen son paket kullanıcının ekranında; örnek devre açık, VCC ağı seçili (işletim sistemi düzeyinde ekran görüntüsü) |

## 10. Testleri yeniden çalıştırma

```bat
scripts\dogrula.cmd          :: tümü (sistemde Node.js yoksa taşınabilir kopyayı kullanır)

npm run typecheck            :: tip denetimi
npm run contracts:check      :: contracts/ klasörü kaynakla aynı mı
npm test                     :: birim testleri            -> tests/results/unit-results.json
npm run test:e2e             :: derler ve uçtan uca testleri çalıştırır
                             ::                            -> tests/results/e2e-results.xml, e2e-output.txt
npm run measure              :: başlangıç/bellek ölçümü    -> tests/results/performance.json
```

Uçtan uca testler yaklaşık 40 saniye sürer; pencereler ekran dışında açılır ve odak almaz.
