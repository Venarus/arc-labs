# SHARED_CONTRACT — NOTREDA Labs paylaşılan veri sözleşmesi

**Sözleşme sürümü:** `1.0.0` · **`schemaVersion`:** `"1.0.0"` · **Proje uzantısı:** `.notreda`

> **English summary.** This document is the authoritative data contract shared by the five
> NOTREDA Labs modules. TypeScript source of truth: `src/shared/contract/types.ts`.
> Machine-readable JSON Schemas (draft 2020-12): `contracts/schemas/*.schema.json`, generated
> from `src/shared/contract/schemas.ts`. Lengths are millimeters, serialized rotations are
> degrees (intrinsic Euler XYZ), electrical quantities are SI. Electrical connectivity is
> expressed only by `PinReference { componentId, pinId }`; nets are the connected components
> of the wire graph and are the single authoritative connectivity model.

| Biçim | Konum |
| --- | --- |
| TypeScript arayüzleri | `src/shared/contract/types.ts` (kopya: `contracts/typescript/`) |
| JSON Schema | `contracts/schemas/*.schema.json` (kaynak: `src/shared/contract/schemas.ts`) |
| Örnek belgeler | `contracts/examples/*.json`, `assets/samples/*.notreda` |
| Doğrulayıcı | `validateAgainstSchema`, `validateProjectDocument` (`@notreda/core`) |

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
  (`src/core/project/serialization.ts`). 1.0.0 ilk yayımlanan biçimdir; kayıtlı geçiş yoktur.
- Modüller manifestlerinde hedefledikleri `contractVersion` değerini bildirir. Kabul koşulu:
  aynı MAJOR ve modülün MINOR değeri çekirdeğinkinden büyük değil.
- Sözleşmeyi değiştiren her düzenleme `schemas.ts` + `types.ts` içinde birlikte yapılır,
  `npm run contracts:generate` çalıştırılır ve sürüm yükseltilir; testler ikisinin ve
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

Tam örnek: `contracts/examples/project.example.json`.

## 7. Bağımsız geliştirilen modüllerle uyum

Diğer dört geliştirici bu belgeyi görmeden çalıştı; alan adlarında farklılık beklenir.
Uyuşmazlıklar veri sözleşmesi değiştirilerek değil, her modülün **adaptöründe** çözülür
(bkz. [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md) §6). Çekirdeğe giren her veri bu sözleşmeye
karşı doğrulanır; uymayan kayıtlar reddedilir ve tanılama panelinde raporlanır.
