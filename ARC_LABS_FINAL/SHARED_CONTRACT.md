# SHARED_CONTRACT — Arc Labs paylaşılan veri sözleşmesi

**Sözleşme sürümü:** `1.0.0` · **`schemaVersion`:** `"1.0.0"` · **Proje uzantısı:** `.arclabs`

Bu belge, bütünleşik Arc Labs ürününün **tek ve yetkili** veri sözleşmesidir. Sözleşme,
PC 1'in yayımladığı 1.0.0 sürümüdür; entegrasyon sırasında beş modülün gerçek gereksinimleriyle
karşılaştırılmış ve **değiştirilmeden** korunmuştur (bkz. bölüm 7 ve 8). Sözleşme artık kendi
paketindedir: `@notreda/shared` (`packages/shared`); çekirdek, masaüstü uygulaması, 3D motoru ve
bileşen kütüphanesi adaptörü aynı paketi kullanır.

> **English summary.** This document is the authoritative data contract of the integrated
> product. TypeScript source of truth: `packages/shared/src/contract/types.ts`.
> Machine-readable JSON Schemas (draft 2020-12): `packages/shared/contracts/schemas/*.schema.json`,
> generated from `packages/shared/src/contract/schemas.ts`. Lengths are millimeters, serialized
> rotations are degrees (intrinsic Euler XYZ), electrical quantities are SI. Electrical
> connectivity is expressed only by `PinReference { componentId, pinId }`; nets are the connected
> components of the wire graph and are the single authoritative connectivity model.

| Biçim | Konum |
| --- | --- |
| TypeScript arayüzleri | `packages/shared/src/contract/types.ts` (kopya: `packages/shared/contracts/typescript/`) |
| JSON Schema (12 varlık + paket şema) | `packages/shared/contracts/schemas/*.schema.json` (kaynak: `packages/shared/src/contract/schemas.ts`) |
| Örnek belgeler | `packages/shared/contracts/examples/*.json`, `examples/*.arclabs` |
| Doğrulayıcı | `validateAgainstSchema`, `validateProjectDocument` (`@notreda/core`) |
| Eşleşme denetimi | `npm run contracts:check -w @notreda/shared`; `packages/core/tests/unit/contract.schemas.test.ts` |

## 1. Ölçü ve koordinat kuralları

| Konu | Kural |
| --- | --- |
| Koordinat sistemi | Sağ el kuralı; **+Y yukarı**; çalışma yüzeyi **X–Z** düzlemi |
| Proje geometrisi, bileşen boyutları | **milimetre** |
| GLB/glTF varlıkları | **metre**; yüklenirken × 1000 (`CONVENTIONS.assetToProjectScale`) |
| Serileştirilmiş dönüş | **derece**; içsel (intrinsic) Euler, sıra **XYZ** |
| Elektriksel büyüklükler | **SI**: V, A, Ω, F, H, Hz, W, s; sıcaklık **K** |
| Kimlikler | `^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`; proje, bileşen örneği, ağ ve bağlantı kimlikleri kararlı ve benzersizdir |
| Pin kimlikleri | 3D varlık, şematik sembol, PCB ayak izi ve simülasyon modelinde **aynıdır** |
| Varlık yolları | Göreli ve taşınabilir: `^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$` (`..`, `\`, sürücü, URL yok), en çok 260 karakter |
| Metin | UTF-8; kullanıcıya görünen adlar `LocalizedText { tr, en?, … }` (Türkçe zorunlu) |
| Zaman | ISO 8601 (`2026-12-02T09:00:00.000Z`) |
| Renk | `#RRGGBB` |

## 2. Varlıklar

Zorunlu alanlar **kalın**. Tam tanım ve sınırlar şemalardadır.

### Project

| Alan | Tür | Açıklama |
| --- | --- | --- |
| **schemaVersion** | `"1.0.0"` | |
| **id** | Id | Proje kimliği (içe aktarılan kopyalar yeni kimlik alır) |
| **name** | string (1–200) | |
| metadata | ProjectMetadata | `createdAt`, `modifiedAt`, `description?`, `generator { name, version }` |
| **settings** | ProjectSettings | `units { length: "mm", angle: "deg" }`, `grid { size, visible, snap }`, `simulation { analysis, temperature }` |
| definitions | ComponentDefinition[] | Projede kullanılan tanımların gömülü anlık görüntüsü |
| **components** | ComponentInstance[] | |
| **nets** | Net[] | Yetkili bağlantı modeli |
| **wires** | Wire[] | |
| **schematic** | SchematicDocument | |
| **pcb** | PcbDocument | |
| extensions | Extensions | Modüle özel veri (anahtar = modül adı, ör. `@notreda/engine3d`) |

### ComponentDefinition (sahibi: `@notreda/components`)

| Alan | Tür | Açıklama |
| --- | --- | --- |
| **schemaVersion**, **id**, **version** | | `version` semver |
| **name**, description | LocalizedText | |
| **category** | enum | `basic`, `resistors`, `capacitors`, `diodes`, `transistors`, `integrated-circuits`, `microcontrollers`, `sensors`, `motors`, `displays`, `power-sources`, `breadboards`, `wires`, `instruments` |
| **referencePrefix** | `^[A-Z]{1,4}$` | `R`, `C`, `D`, `Q`, `U`, … |
| **pins** | PinDefinition[] | |
| internalConnections | Id[][] | Bileşen içinde kalıcı olarak bağlı pin grupları (breadboard şeritleri, 4 bacaklı düğme) |
| **parameters** | ParameterDefinition[] | `id`, `name`, `kind` (`number`/`integer`/`boolean`/`string`/`enum`), `unit?`, `default`, `min?`, `max?`, `options?` |
| **dimensions** | `{ width, height, depth }` | mm; X, Y, Z |
| **assets** | `{ model?, thumbnail?, symbol?, footprint? }` | Göreli yollar |
| simulation | `{ model, parameterMap? }` | Simülasyon modeli bağlaması |
| tags, manufacturer, partNumber, extensions | | |

### PinDefinition

**id**, **name**, number?, **electricalType** (`passive`, `input`, `output`, `bidirectional`,
`power-in`, `power-out`, `ground`, `open-collector`, `open-emitter`, `tri-state`, `analog`,
`no-connect`), **position** (Vec3, bileşen yerel uzayı, mm), direction?, description?,
limits? (`maxVoltage` V, `maxCurrent` A).

### ComponentInstance

**id**, **definitionId**, definitionVersion?, **reference** (`R1`), label?,
**transform** (Transform3D), **parameters** (`Record<parameterId, number|string|boolean>`, SI),
locked?, extensions?.

### Transform3D

**position** `{x,y,z}` mm · **rotation** `{x,y,z}` derece (Euler XYZ) · scale? (varsayılan 1).

### PinReference

`{ componentId, pinId }` — bir elektriksel uca başvurmanın **tek** yolu.

### Net

**id**, **name**, **class** (`signal` | `power` | `ground`), **pins** (PinReference[]), extensions?.

### Wire

**id**, **netId**, **kind** (`jumper` | `contact` | `logical`), **from**, **to** (PinReference),
color?, path? (Vec3[], yalnızca görsel), extensions?.

| `kind` | Anlam |
| --- | --- |
| `jumper` | 3D çalışma alanındaki fiziksel esnek kablo |
| `contact` | Doğrudan mekanik temas (breadboard deliğine takılan bacak, sokete oturan modül) |
| `logical` | Şematikte/bağlantı listesinde bildirilmiş, henüz 3D karşılığı olmayan bağlantı |

### SchematicDocument / PcbDocument (ayrıntı sahibi: `@notreda/pcb-schematic`)

Çekirdek yalnızca ortak zarfı tanımlar; modüle özel veri `extensions` altında tutulur.

- `SchematicDocument { schemaVersion, sheets[] }`; sayfa: `id`, `name`, `size`, `symbols[]`
  (`componentId` başvurur), `wires[]` ve `labels[]` (`netId` başvurur).
- `PcbDocument { schemaVersion, board { outline[], thickness, copperLayers }, layers[],
  footprints[] (componentId), traces[] (netId, layerId), vias[] (netId), zones?[], designRules }`.

Şematik ve PCB öğeleri **bağlantı tanımlamaz**; var olan `componentId`/`netId` değerlerine
başvurur. Çizilen bir hat, ağın görsel karşılığıdır.

### SimulationRequest / SimulationResult (sahibi: `@notreda/simulation`)

- İstek: **id**, **projectId**, **createdAt**, **analysis** (`dc-operating-point` | `transient`
  | `dc-sweep` | `ac-sweep` | `interactive`), **circuit** `{ components, nets, definitions }`,
  groundNetId?, probes?, firmware? (göreli yol), options? (`temperature` K, …).
- Sonuç: **requestId**, **status** (`completed` | `failed` | `cancelled`), **analysisType**,
  **startedAt**, **finishedAt**, sweep?, **netVoltages** `[{ netId, values[] }]` (V, toprak ağına
  göre), **pinCurrents** `[{ pin, values[] }]` (A, pine giren yön pozitif), componentStates?,
  **diagnostics**, statistics? (motorun ölçtüğü değerler).

Çekirdek isteği `buildSimulationRequest()` ile bağlantı modelinden üretir; sonuçları
arayüze almadan önce şemaya karşı doğrular ve kendisi hiçbir elektriksel değer hesaplamaz.

## 3. Bağlantı modeli kuralları

1. Bir pin en çok **bir** ağa aittir.
2. Bir bağlantının iki ucu da `netId` ile gösterilen ağın üyesidir.
3. Ağlar, bağlantı grafiğinin (ve tanımlardaki `internalConnections` gruplarının) bağlı
   bileşenleridir. İki pini bağlamak her zaman bir `Wire` kaydı oluşturur.
4. Bağlantı modeli yalnızca komutlarla değişir:

| Komut | Etki |
| --- | --- |
| `connectivity/connect { from, to, kind?, color?, path?, netName? }` | Ağ oluşturur, genişletir veya iki ağı birleştirir |
| `connectivity/remove-wire { wireId }` | Bağlantıyı siler; ağ bölünebilir veya yok olabilir |
| `connectivity/disconnect-pin { pin }` | Pinin tüm bağlantılarını kaldırır |
| `component/remove { componentId }` | Bileşeni, bağlantılarını, sembol ve ayak izlerini kaldırır |
| `net/update { netId, patch { name?, class? } }` | |

Birleştirmede kimliğini koruyan ağ: `ground` > `power` > `signal`, eşitlikte daha çok pini olan.
Birleştirilen ağa başvuran şematik/PCB öğelerinin `netId` değeri otomatik güncellenir.
Bölünmede en büyük grup özgün kimliği korur; diğerleri `NET<n>` adıyla yeni ağ olur.
İki pinden az üyesi kalan ağ silinir.

Diğer komutlar: `project/rename`, `project/set-description`, `project/update-settings`,
`component/add`, `component/update`, `component/set-transform`, `component/set-parameter`,
`wire/update`, `schematic/replace`, `pcb/replace`, `extensions/set`, `batch`.

## 4. Doğrulama

`validateProjectDocument(value, resolver?)` iki aşamalıdır.

**Şema** (ihlalde belge açılmaz): tür, zorunlu alan, bilinmeyen alan (`additionalProperties:
false`), desen ve sınır denetimleri; hata konumu JSON Pointer olarak verilir.

**Bütünlük** kodları:

| Kod | Önem | Açılışı engeller mi? |
| --- | --- | --- |
| `DUPLICATE_COMPONENT_ID`, `DUPLICATE_NET_ID`, `DUPLICATE_WIRE_ID`, `DUPLICATE_DEFINITION_ID`, `FORBIDDEN_KEY` | hata | **evet** |
| `NET_UNKNOWN_COMPONENT`, `NET_UNKNOWN_PIN`, `PIN_IN_MULTIPLE_NETS`, `WIRE_UNKNOWN_NET`, `WIRE_UNKNOWN_COMPONENT`, `WIRE_UNKNOWN_PIN`, `WIRE_ENDPOINT_NOT_IN_NET`, `INTERNAL_CONNECTION_CONFLICT`, `DEFINITION_DUPLICATE_PIN`, `DEFINITION_UNKNOWN_PIN`, `SCHEMATIC_UNKNOWN_*`, `PCB_UNKNOWN_*` | hata | hayır (listelenir) |
| `DEFINITION_UNRESOLVED`, `DUPLICATE_REFERENCE`, `DUPLICATE_NET_NAME`, `NET_DUPLICATE_PIN`, `NET_NOT_FULLY_WIRED`, `PARAMETER_UNKNOWN`, `PARAMETER_INVALID`, `WIRE_SELF_LOOP` | uyarı | hayır |

Tanım çözümleme sırası: önce projeye gömülü anlık görüntü, sonra kütüphane.

## 5. Sürümleme

- `schemaVersion` anlamsal sürümdür. Uygulama, kendi sürümünden **yeni** belgeleri açmaz
  (veri kaybına yol açacak kısmi okuma yapılmaz).
- Eski belgeler `ProjectMigration { from, to, migrate() }` zinciriyle yükseltilir
  (`packages/core/src/core/project/serialization.ts`). 1.0.0 ilk yayımlanan biçimdir; kayıtlı geçiş yoktur.
- Modüller manifestlerinde hedefledikleri `contractVersion` değerini bildirir. Kabul koşulu:
  aynı MAJOR ve modülün MINOR değeri çekirdeğinkinden büyük değil.
- Sözleşmeyi değiştiren her düzenleme `schemas.ts` + `types.ts` içinde birlikte yapılır,
  `npm run contracts:generate -w @notreda/shared` çalıştırılır ve sürüm yükseltilir; testler ikisinin ve
  `contracts/` klasörünün eşleşmesini zorunlu kılar.

## 6. Proje dosyası örneği (kısaltılmış)

```json
{
  "schemaVersion": "1.0.0",
  "id": "prj_sample_led_resistor",
  "name": "LED ve Akım Sınırlama Direnci",
  "settings": { "units": { "length": "mm", "angle": "deg" }, "grid": { "size": 2.54, "visible": true, "snap": true }, "simulation": { "analysis": "dc-operating-point", "temperature": 300.15 } },
  "components": [
    { "id": "cmp_r1", "definitionId": "sample.resistor", "reference": "R1",
      "transform": { "position": { "x": 0, "y": 0, "z": 0 }, "rotation": { "x": 0, "y": 0, "z": 0 } },
      "parameters": { "resistance": 330, "powerRating": 0.25 } }
  ],
  "nets": [ { "id": "net_vcc", "name": "VCC", "class": "power", "pins": [ { "componentId": "cmp_v1", "pinId": "pos" }, { "componentId": "cmp_r1", "pinId": "p1" } ] } ],
  "wires": [ { "id": "wire_1", "netId": "net_vcc", "kind": "jumper", "from": { "componentId": "cmp_v1", "pinId": "pos" }, "to": { "componentId": "cmp_r1", "pinId": "p1" }, "color": "#B03A2E" } ],
  "schematic": { "schemaVersion": "1.0.0", "sheets": [] },
  "pcb": { "schemaVersion": "1.0.0", "board": { "outline": [], "thickness": 1.6, "copperLayers": 2 }, "layers": [], "footprints": [], "traces": [], "vias": [], "designRules": { "minTraceWidth": 0.2, "minClearance": 0.2, "minViaDiameter": 0.6, "minViaDrill": 0.3 } }
}
```

Tam örnek: `packages/shared/contracts/examples/project.example.json`. Uygulamanın kendisiyle oluşturulmuş gerçek projeler: `examples/*.arclabs`.

## 7. Modüllerin sözleşmeyle uzlaştırılması

Diğer dört modül bu belgeyi görmeden geliştirildi; her birinin kendi veri biçimi vardı.
Uyuşmazlıklar **sözleşme değiştirilerek değil, adaptör katmanında** çözüldü. Çekirdeğe giren her
veri bu sözleşmeye karşı doğrulanır; uymayan kayıtlar reddedilir ve tanılama panelinde raporlanır.

| Sözleşme varlığı | Modülün kendi biçimi | Uzlaştırma (kaynak dosya) |
| --- | --- | --- |
| `ComponentDefinition` | `@notreda/components`: katalog + bileşen başına metadata JSON (kendi şeması, kendi kategori adları, bağlantı noktası tabloları) | `apps/desktop/src/integration/components/conversion.ts` — her tanım sözleşme biçimine çevrilir ve şemaya karşı doğrulanır (100/100 kabul) |
| `ComponentInstance`, `Wire`, `Net` | `@notreda/engine3d`: `name`, `contacts`, `wires[].start/end` içeren kendi proje modeli | Paketin çekirdek köprüsü (`packages/engine3d/src/integration/core/`): motor projeyi okur, yalnızca çekirdek komutu gönderir |
| `SimulationRequest` / `SimulationResult` | `@notreda/simulation`: kendi `Project`, `AnalysisSpec` (`dc`, `transient`, `ac`, …) ve sonuç biçimi; sıcaklık °C | `integration/simulation/circuitTranslator.ts`, `resultTranslator.ts` — istek/sonuç çevirisi; sonuç arayüze alınmadan önce şemaya karşı doğrulanır |
| `SchematicDocument`, `PcbDocument` | `@notreda/pcb-schematic`: çok daha ayrıntılı kendi belge biçimi | `integration/eda/projection.ts` (çekirdek → düzenleyici), `commands.ts` (düzenleme → çekirdek komutları); belge, sözleşme zarfının içinde `extensions['@notreda/pcb-schematic']` altında saklanır |
| `PinDefinition.id` | Dört ayrı kimlik uzayı: kütüphane pinleri, simülasyon modeli uçları, sembol pinleri, ayak izi pedleri | `packages/components/src/bindings/componentBindings.ts` — bileşen başına `pinMap`/`padMap`; projede **yalnızca kütüphanenin pin kimliği** saklanır |

### Kimlikler

- **Tanım kimliği** kütüphanenin kimliğidir (`resistor-axial`, `board-arduino-uno-r3`, …). Simülasyon
  modeli (`resistor`), sembol (`resistor`) ve ayak izi (`r_axial_p10.16`) kimlikleri tanımın
  `extensions` alanında taşınır; proje içinde başka hiçbir yerde kullanılmaz.
- **Örnek, ağ ve bağlantı kimlikleri** çekirdek tarafından üretilir (`cmp_<uuid>`, `net_<uuid>`,
  `wire_<uuid>`) ve bütün çalışma alanlarında aynıdır: şematikteki sembol, karttaki ayak izi ve
  simülasyon sonucu aynı `componentId` / `netId` değerlerine başvurur.
- Bir elektriksel bağlantı her zaman `{ componentId, pinId }` çiftidir; bağlantı hiçbir zaman
  yalnızca grafik koordinatlardan çıkarılmaz. Görsel olarak kesişen iki kablo bağlı değildir.

### `extensions` anahtarları

Sözleşmenin öngördüğü genişletme alanı, modüle özel veriyi sözleşmeyi değiştirmeden taşır.
Anahtar her zaman modülün paket adıdır; içerik `formatVersion` taşır.

| Nerede | Anahtar | İçerik |
| --- | --- | --- |
| `ComponentDefinition.extensions` | `@notreda/components` | Kütüphane kategorisi, rol (`part` / `prototyping`), montaj biçimi, doğrulama durumu, veri sayfası değerleri, destek özeti, breadboard temas grupları. 0.10.0: kategori içindeki grup (`group`), kılıf adı (`mounting.package`), düzenlenemeyen teknik değerler (`partValues`) |
| | `@notreda/engine3d` | Sınır kutusu, yerleşim biçimi, çarpışma kutuları, pin başına model çapası (`anchorNode`) ve kablo bağlama noktası, görsel bağlamalar |
| | `@notreda/simulation` | `kind` (`model`: motorun bir modeliyle hesaplanır; `connectivity`: yalnızca iletken, ör. breadboard ve kablolar), `modelId`, `pinMap`, `parameterMap`, sabit parametreler, adlandırılmış değer dönüşümleri, sınır değerleri. Anahtar yoksa bileşenin simülasyon modeli yoktur |
| | `@notreda/pcb-schematic` | `role`, `symbolId`, `pinMap`, `footprintId`, `footprintMatch`. 0.10.0: `numbering` (`part`: sembol pinleri ve pedler parçanın kendi pin numaralarını taşır; yoksa sembolün numaraları), `footprintMounting` (`off-board`: karta lehimlenmeyen parça, ayak izi bir kablo pedi sırasıdır), `wirePads` (karta lehimlenen parçanın yanındaki kablo pedleri) |
| `ComponentInstance.extensions` | `@notreda/pcb-schematic` | Örneğe özel ayak izi ataması, ped eşlemesi, PCB politikası (`include` / `exclude`), şemada yazılan değer metni, `placement: "unresolved"` (şemada eklenmiş, tezgâhta henüz yerleştirilmemiş) |
| `Project.extensions` | `@notreda/simulation` | Analiz parametreleri, sanal ölçü aletlerinin ayarları ve problar, mikrodenetleyici aygıt yazılımı (Intel HEX metni), gösterim seçenekleri |
| `SchematicDocument.extensions`, `PcbDocument.extensions` | `@notreda/pcb-schematic` | Düzenleyicinin tam belgesi (`{ formatVersion, document }`); zarfın ortak alanları (semboller, ayak izleri, hatlar) çekirdeğin bütünlük denetimi için doldurulur |

0.10.0’da eklenen alanların hepsi isteğe bağlıdır ve `extensions` içindedir: sözleşmenin kendisi
(`schemaVersion` 1.0.0, `packages/shared`) değişmemiştir ve 0.9.0 ile yazılmış projeler aynen
okunur. Bir genişleme paketinin getirdiği lehim deseninde `assets.footprint`, desenin tek tek
dosyası yerine paketin `footprints.json` dosyasını gösterir.

Bilinmeyen bir anahtar korunur: bir modül yüklü değilken açılıp kaydedilen proje o modülün
verisini kaybetmez. Okunamayan modül verisi (ör. bozulmuş bir şema belgesi) projenin açılmasını
engellemez; ayrı tutulur ve kullanıcıya Türkçe bir bildirimle söylenir.

### Bağlantı türleri ve çalışma alanları

| `Wire.kind` | Oluşturan | Simülasyon | Şematik | PCB |
| --- | --- | --- | --- | --- |
| `contact` | 3D: bacağın breadboard deliğine ya da sokete oturması | bağlantı | ağ üyeliği | ağ üyeliği (breadboard karta aktarılmaz) |
| `jumper` | 3D: kablo aracı | bağlantı | ağ üyeliği | ağ üyeliği (kablo karta aktarılmaz) |
| `logical` | Şematik: çizilen hat | bağlantı | çizilen hat | ağ üyeliği |

`logical` bir bağlantı, 3D çalışma alanında fiziksel karşılığı kurulana kadar **çözülmemiş**
sayılır ve orada listelenir; kablo ya da bileşen yerleşimi otomatik olarak uydurulmaz. Fiziksel
(`contact`, `jumper`) bir bağlantı şematikten kaldırılamaz; düzenleme gerekçesiyle reddedilir.

## 8. Ölçü ve koordinat dönüşümleri

| Sınır | Dönüşüm | Yer |
| --- | --- | --- |
| GLB (metre) → 3D çalışma alanı (mm) | × 1000, bir kez, varlık hazırlanırken | `packages/engine3d/src/assets/AssetManager.ts` |
| GLB (metre) → 3D PCB görünümü (mm) | × 1000, bir kez | `packages/pcb-schematic/src/viewer3d/buildPcbScene.ts` |
| Model başlangıç noktası → ayak izi başlangıç noktası | Model pinleri pedlerin üzerine gelecek biçimde döndürme + öteleme; hizalanamayan modeller yerine sade gövde | `apps/desktop/src/integration/eda/modelPlacement.ts`; ölçüm: `ACCURACY_REPORT.md` |
| Proje sıcaklığı (K) → motor (°C) | − 273,15 | `integration/simulation/circuitTranslator.ts` |
| Parametre değerleri | Kütüphane ve motor SI kullanır; biçimi farklı olan değerler bağlama tablosunda adlandırılmış dönüşümle çevrilir (ör. LED mercek rengi `#rrggbb` → modelin renk adı) | `integration/simulation/transforms.ts` |
| 3D (X–Z düzlemi, +Y yukarı) ↔ kart (X–Y, mm) | Kartın kendi 2B koordinat sistemi; 3D PCB görünümü kartı X–Z düzlemine yatırır | `packages/pcb-schematic/docs/COORDINATE_SYSTEMS.md` |

Çift dönüşüm, model yüklenirken metadata ile karşılaştırılarak yakalanır: her modelin sınır
kutusu ve pin çapaları tanımdaki milimetre değerleriyle karşılaştırılır
(`packages/components/tests/assets.test.ts`, çekirdek kütüphanenin 100 modeli;
`tests/integration/expansion-3d.test.ts`, genişleme paketinin 1.690 modeli).

## 9. Geçişler (migration)

`schemaVersion` 1.0.0’dır ve entegrasyon bir geçiş gerektirmemiştir: modüllerin bütün ek verisi
`extensions` altında taşınabilmiştir. Gelecekte sözleşme değişirse geçişler
`packages/core/src/core/project/serialization.ts` içindeki `ProjectMigration` zincirine eklenir;
modül verisinin kendi sürümü (`formatVersion`) ilgili modülün adaptöründe yükseltilir.
