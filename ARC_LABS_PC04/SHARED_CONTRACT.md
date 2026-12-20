# Paylaşılan Sözleşme: Varsayımlar ve Çözülmemiş Konular (SHARED_CONTRACT)

> **Durum: YEREL VARSAYIM.** Paylaşılan arayüzler PC 1 (`@notreda/core`) tarafından bağımsız geliştirilmektedir ve bu oturumda
> erişilebilir değildir. Aşağıdaki tipler görev tanımındaki ortak sözleşmeye (şema sürümü `1.0.0`, kararlı kimlikler, bileşen
> kimliği + bacak kimliği ile bağlantı) göre bu modülün yaptığı varsayımlardır. **Diğer modüllerle uyumluluk DOĞRULANMAMIŞTIR.**

Tek doğruluk kaynağı: `src/shared/types.ts`. Makinece okunabilir karşılıklar: `contracts/*.schema.json`.

## 1. Sözleşme özeti

| Varlık | Bu modüldeki tanım | Kullanım |
|---|---|---|
| `Project` | `schemaVersion, id, name, revision?, components, nets, wires, schematic, pcb, settings, definitions?` | Girdi (anlık görüntü) |
| `ComponentInstance` | `id, definitionId, reference?, parameters?, state?, transform?` | Girdi |
| `ComponentDefinition` | `id, name, category?, pins[], internalConnections?, simulation?, ratings?` | Girdi (isteğe bağlı; PC 3) |
| `PinDefinition` | `id, name?, number?, electricalType?` | Girdi |
| `PinReference` | `componentId, pinId` | Girdi ve çıktı |
| `Net` | `id, name?, pins: PinReference[], role?: 'ground'\|'power'\|'signal'` | Girdi |
| `Wire` | `id, from: PinReference, to: PinReference, netId?` | Girdi |
| `Transform3D` | `position (mm), rotation (derece), scale?` | **Yok sayılır** |
| `SchematicDocument`, `PcbDocument` | opak nesne veya `null` | **Yok sayılır** |
| `SimulationRequest` | `schemaVersion, requestId?, analysis, options?, limits?, environment?, probes?, progressIntervalMs?` | Girdi |
| `SimulationResult` | bkz. API_REFERENCE.md | Çıktı |

Kurallar:

- Her proje, bileşen örneği, kablo, ağ ve bacak **kararlı bir kimliğe** sahip olmalıdır. Yinelenen kimlik `CONN_DUPLICATE_ID` hatasıdır.
- Her elektriksel bağlantı **bileşen kimliği + bacak kimliği** ile verilir. Motor bağlantıyı asla geometriden türetmez; `transform`,
  `schematic`, `pcb` okunmaz.
- Elektriksel düğüm = (ağ üyelikleri) ∪ (kablo uçları) ∪ (bileşen içi bağlantı grupları) üzerinde birleşim kümesi (union-find).
  Bir bacak hem ağda hem kabloda geçebilir; `wire.netId` verilmiş ve gerçek bağlantıyla çelişiyorsa `CONN_NET_INCONSISTENT` uyarısı verilir.
- Görsel kablo kesişimi bağlantı OLUŞTURMAZ; açık bağlantı noktası için `junction` bileşeni veya ortak ağ kullanılır.
- Breadboard bağlantısı, modelin bildirdiği iç bağlantı gruplarıyla kurulur (delik şeritleri, güç rayları); komşu delikler
  kendiliğinden bağlı sayılmaz.
- Birimler SI'dır (V, A, Ω, F, H, W, Hz, s, C, J). Parametre değerleri sayı veya mühendislik önekli metin olabilir (`"4.7k"`, `"100n"`).

## 2. Bu modülün eklediği (PC 1 sözleşmesinde bulunmayabilecek) alanlar

| Alan | Neden | PC 1 tarafında yoksa |
|---|---|---|
| `Project.revision` | Sonuca kopyalanır (`projectRevision`) | `null` döner; eskimiş sonuç koruması `snapshotId` ile sürer |
| `Project.definitions` | Bileşen tanımlarını projeyle birlikte taşıma | `engine.registerDefinitions(...)` kullanılabilir veya tanım kimliği doğrudan model kimliği/takma adı olabilir |
| `ComponentDefinition.simulation { modelId, parameters, pinMap }` | Kütüphane bileşenini simülasyon modeline bağlama | Tanım kimliği model kaydında aranır (kimlik veya takma ad) |
| `ComponentDefinition.internalConnections` | Kütüphanenin bildirdiği kalıcı iç bağlantılar | Modelin kendi iç bağlantı grupları kullanılır |
| `ComponentDefinition.ratings` | Doğrulanmış sınır değerleri | Sınır uyarısı üretilmez (motor sınır uydurmaz) |
| `ComponentInstance.state` | Etkileşimli durum (`closed`, `pressed`, `position`, `level`, `serialInput` …) | Varsayılan parametre değeri kullanılır |
| `ProjectSettings.simulation` | `groundNetId`, `groundPolicy`, `ambientTemperatureC`, `unsupportedComponentPolicy` | Varsayılanlar: otomatik toprak, 25 °C, desteklenmeyen bileşen = açık devre + uyarı |
| `Net.role = 'ground'` | Toprak ağını açıkça işaretleme | `ground` bileşeni veya `settings.simulation.groundNetId` kullanılır |

Bilinmeyen ek alanlar kabul edilir ve yok sayılır; bu nedenle PC 1'in daha zengin proje belgesi doğrudan verilebilir.

## 3. Bacak kimliği eşlemesi (PC 3 ile)

Model bacak adları (`anode`, `cathode`, `1A`, `D13` …) ile bileşen kütüphanesinin bacak kimlikleri farklı olabilir. Çözümleme sırası:

1. `definition.simulation.pinMap[modelBacağı]` (açık eşleme),
2. tanım bacak kimliği = model bacak kimliği (büyük/küçük harfe duyarsız),
3. model bacağının takma adlarından biri (ör. `a`, `k`, `1`, `2`, bacak numaraları).

Eşlenemeyen bacak `CONN_INVALID_PIN` ("Geçersiz bağlantı noktası") üretir. Model kimlikleri, bacak adları ve takma adlar
`SIMULATION_MODEL_CATALOG.json` içindedir; PC 3 kütüphanesi bu dosyaya göre `simulation.modelId` ve gerekirse `pinMap` vermelidir.

## 4. Toprak referansı

Öncelik: `ground` modelli bileşenin bağlı olduğu düğüm → `role: 'ground'` ağları → `settings.simulation.groundNetId`. Hiçbiri yoksa:
`groundPolicy: 'auto'` (varsayılan) → bir kaynağın eksi ucu referans seçilir ve `CONN_NO_GROUND` uyarısı verilir
("Devrede toprak bağlantısı bulunamadı"); `'require'` → `CONN_NO_GROUND_REQUIRED` hatası. Birden çok bağımsız devre desteklenir
(`CONN_MULTIPLE_CIRCUITS` bilgi kaydı; her biri kendi referansıyla çözülür).

## 5. Sürümleme ve eskimiş sonuç koruması

- `schemaVersion` ana sürümü `1` olmalıdır; aksi halde `PROJECT_SCHEMA_VERSION` hatası.
- `snapshotId`: arındırılmış proje anlık görüntüsünün kararlı JSON gösteriminin içerik özeti. Aynı içerik → aynı özet (alan sırası önemsiz).
- Her `SimulationResult`, `projectId`, `projectRevision` ve `snapshotId` taşır. PC 1 sonucu uygulamadan önce
  `engine.isResultCurrent(result)` veya kendi revizyon karşılaştırmasını kullanmalıdır.
- Çalışan bir analiz sırasında farklı içerikli proje yüklenirse analiz `cancelled` olur ve `STALE_SNAPSHOT` tanılaması eklenir.

## 6. Çözülmemiş uyumluluk konuları (PC 1 ile netleştirilecek)

| # | Konu | Bu modülün varsayımı | Uyarlama yeri |
|---|---|---|---|
| 1 | `Project` alan adları ve iç içe yapı | Bölüm 1'deki düz yapı | `src/integration/projectValidator.ts` |
| 2 | Bileşen parametrelerinin yeri ve adları (`parameters` mı, başka bir alan mı) | `instance.parameters` + `definition.simulation.parameters` | `src/netlist/resolve.ts` |
| 3 | Etkileşimli durumun taşınması (`state`) | `instance.state` ve `handle.setComponentState()` | `src/engine/engine.ts` |
| 4 | Revizyon kimliği türü | `number \| string`, isteğe bağlı | `shared/types.ts` |
| 5 | Ağ ve kablo ilişkisi (kablolar ağlara mı ait, ağlar kablolardan mı türetilir) | İkisi de bağlantı kaynağıdır; birleşimleri alınır | `src/connectivity/analyzer.ts` |
| 6 | Breadboard delik kimlikleri | `a1…j63`, `tp1…`, `tn1…`, `bp1…`, `bn1…` (yerel adlandırma) | Model `pinMap` veya PC 3 `internalConnections` |
| 7 | Bileşen tanım kimlikleri ↔ model kimlikleri | Tanım `simulation.modelId` verir veya kimlikler/takma adlar eşleşir | `SIMULATION_MODEL_CATALOG.json` |
| 8 | Sınır değerlerinin (ratings) kaynağı | Tanımda veya örnek parametrelerinde açıkça verilir | `ComponentDefinition.ratings` |
| 9 | Çevresel girişler (sıcaklık, ışık …) | `SimulationRequest.environment` | `shared/types.ts` |
| 10 | Sonuçların PC 1 deposunda saklanma biçimi | JSON: `serializeResult()` / `contracts/simulation-result.schema.json`; bellekte tipli diziler | `src/engine/serialization.ts` |
| 11 | İşçi yaşam döngüsünün sahibi | Çağıran (PC 1) işçiyi oluşturur ve sonlandırır | `INTEGRATION_GUIDE.md` |
| 12 | Yerelleştirme anahtarları | `messageKey` = tanılama kodu; metinler `src/locales` | PC 1 kendi çeviri sistemine `messageKey` + `params` ile bağlayabilir |

## 7. Ölçü ve koordinat kuralları

Geometri (mm), GLB (metre) ve dönüş (derece) kuralları bu modülü etkilemez: simülasyon girdisinde geometri kullanılmaz. Elektriksel
bacak kimlikleri tüm modüllerde aynı kalmalıdır; sonuçlar bileşen ve bacak kimlikleriyle anahtarlanır (PC 2 bu kimliklerle 3B
nesnelere bağlar).
