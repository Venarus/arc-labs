# ARCHITECTURE — Mimari

Arc Labs, beş bağımsız modülün tek bir Electron uygulamasında birleştirildiği, çevrimdışı
çalışan bir elektronik mühendisliği masaüstü uygulamasıdır. Bu belge bütünleşik ürünün
yapısını anlatır; her paketin kendi iç mimarisi kendi `ARCHITECTURE.md` dosyasındadır.

## 1. Genel görünüm

```
                           ┌───────────────────────── Electron ana süreç ─────────────────────────┐
                           │ pencere • güvenlik (CSP, ağ engeli, protokol) • dosya G/Ç (atomik)   │
                           │ ayarlar • son projeler • kurtarma anlık görüntüleri • günlük          │
                           └──────────────▲───────────────────────────────────────────────────────┘
                                          │ doğrulanmış IPC (preload: window.notreda)
┌─────────────────────────────────────────┴───────────────── arayüz süreci (sandbox) ─────────────────────────────┐
│  KABUK (apps/desktop/src/renderer)                                                                              │
│  başlık çubuğu • araç çubuğu • çalışma alanı sekmeleri • sol/sağ/alt paneller • pencereler • durum çubuğu        │
│                                                                                                                 │
│  ÇEKİRDEK (@notreda/core)          tek yetkili proje durumu                                                      │
│  ProjectSession ── komutlar ──► bağlantı modeli (ağlar) ── geri al / yinele ── doğrulama ── modül kaydı          │
│        ▲                 ▲                    ▲                         ▲                                        │
│        │ komut           │ komut              │ istek / sonuç           │ komut (izdüşüm ↔ çeviri)               │
│  ┌─────┴──────┐   ┌──────┴───────┐   ┌────────┴─────────┐   ┌───────────┴────────────┐                           │
│  │ bileşen    │   │ 3D motoru    │   │ simülasyon       │   │ şematik + PCB          │   ADAPTÖRLER              │
│  │ kütüphanesi│   │              │   │ çevirici + servis│   │ izdüşüm + komut çevirisi│  (apps/desktop/src/       │
│  │ adaptörü   │   │ adaptörü     │   │ + çalışma tezgâhı│   │ + düzenleyici yüzeyi   │   adapters, integration)  │
│  └─────┬──────┘   └──────┬───────┘   └────────┬─────────┘   └───────────┬────────────┘                           │
│  @notreda/         @notreda/          @notreda/simulation        @notreda/pcb-schematic                          │
│  components        engine3d           (iş parçacığı)             (iş parçacığı: yönlendirme, DRC, dolgu)         │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
        notreda://app/module-assets/…  →  assets/ (GLB modeller, küçük resimler, metadata, semboller, ayak izleri)
```

Temel kural: **elektriksel bağlantının tek sahibi çekirdektir.** Hiçbir düzenleyici devrenin
kendi kopyasını tutmaz; hepsi çekirdek projesini okur ve onu yalnızca doğrulanan komutlarla
değiştirir. Bu yüzden 3D tezgâhta, şematikte, simülasyonda ve kartta aynı bileşen ve ağ
kimlikleri geçerlidir ve tek bir geri al/yinele geçmişi vardır.

## 2. Çalışma alanı (npm workspaces)

| Yol | Paket | Kaynak | Görev |
| --- | --- | --- | --- |
| `packages/shared` | `@notreda/shared` 1.0.0 | PC 1’den ayrıldı | Veri sözleşmesi: TypeScript tipleri, JSON şemaları, sürüm ve ölçü sabitleri |
| `packages/core` | `@notreda/core` 0.2.1 | PC 1 | Proje oturumu, komutlar, bağlantı modeli, doğrulama, serileştirme, modül kaydı ve modül sözleşmesi, çeviri (i18n) |
| `packages/engine3d` | `@notreda/engine3d` 0.4.0 | PC 2 | Three.js 3D laboratuvarı: kamera, yerleştirme, breadboard, pin yakalama, çarpışma, 3D kablolar, varlık yükleme |
| `packages/components` | `@notreda/components` 1.2.0 | PC 3 | Çekirdek kütüphane (103 bileşen): katalog, metadata, GLB modeller, küçük resimler, pin ve temas tabloları; modüller arası bağlama tablosu. `expansions/` altında genişleme paketleri (1.690 bileşen) ve içe aktarma betiği |
| `packages/simulation` | `@notreda/simulation` 0.1.1 | PC 4 | Devre çözücü (DC, geçici, AC, tarama), sayısal çekirdek, ATmega328P emülasyonu, ölçü aletleri |
| `packages/pcb-schematic` | `@notreda/pcb-schematic` 0.3.0 | PC 5 | Şematik ve PCB düzenleyicileri, ERC/DRC, yönlendirme, 3D PCB, üretim dışa aktarımı |
| `apps/desktop` | `@notreda/desktop` 0.12.0 | PC 1 kabuğu + entegrasyon | Electron uygulaması: kabuk, adaptörler, entegrasyon katmanı |
| `assets/` | — | `npm run assets:sync` | Çalışma zamanı varlıklarının tek kopyası (paketlerden toplanır; elle düzenlenmez) |
| `examples/` | — | `scripts/build-examples.mjs` | Uygulamanın kendisiyle oluşturulmuş dört örnek proje ve 14 örnek aygıt yazılımı |
| `education/` | — | `npm run circuits` | Devre Kütüphanesi: tarifler (`src/catalog`), tariften proje kuran ve el hesabıyla doğrulayan üretici (`src`), üretilmiş kütüphane (`library`: 226 devre). Uygulamaya `resources/circuits` olarak paketlenir (§5.5) |
| `tests/` | — | entegrasyon | Modüller arası birim/entegrasyon/doğruluk testleri ve uçtan uca testler |
| `benchmarks/` | — | entegrasyon | Uygulama ölçümlerinin sonuçları |
| `scripts/` | — | entegrasyon | Derleme, varlık eşitleme, destek matrisi, lisans bildirimi, test, ölçüm, paket doğrulama |

Bağımlılık yönü tek yönlüdür: `shared` ← `core` ← `desktop`; modül paketleri birbirini içe
aktarmaz. `components` yalnızca `shared` paketine bağlıdır. Uygulama, dört modül paketini
yayımlanmış giriş noktalarından (`dist/`) kullanır; yani modül geliştiricilerinin sınadığı kodla
aynı kod çalışır.

Tek bir kök `package.json` ve tek bir `package-lock.json` vardır. Ortak bağımlılıkların
(Electron 45.6.0, React 19.3.1, three 0.187.0, TypeScript 7.0.2, Vite 8.4.1, vitest 5.1.2)
her birinin kurulu **tek** sürümü bulunur.

## 3. Süreçler ve güvenlik sınırları

| Süreç | Kod | Yetki |
| --- | --- | --- |
| Ana süreç | `apps/desktop/src/main` | Dosya sistemi, pencereler, yerel iletişim kutuları. Ağ erişimi yok |
| Önyükleme | `apps/desktop/src/preload` | Yalnızca `window.notreda` köprüsünü açar (72 satır) |
| Arayüz | `apps/desktop/src/renderer` + adaptörler + modüller | Korumalı alan (sandbox), Node.js yok, `contextIsolation` açık |
| İş parçacıkları | simülasyon, ölçü aleti, şematik/PCB motoru, proje doğrulaması | Arayüz sürecinin içinde; uzun hesaplar arayüzü kilitlemez ve iptal edilebilir |

Arayüz bir dosya yolu veremez: yollar yerel aç/kaydet pencerelerinden gelir ve arayüze opak
tutamaç olarak verilir. Uygulama `notreda://app/` protokolünden yalnızca kendi derleme
klasörünü ve `module-assets` klasörünü sunar. Ayrıntı: `SECURITY_REPORT.md`.

## 4. Çekirdek: tek yetkili durum

- **`ProjectSession`** açık projeyi tutar. Değişiklik yalnızca `dispatch(command)` ile olur;
  komut indirgenir, sonuç bütünlük açısından denetlenir, geri alma geçmişine tek adım olarak
  yazılır ve abonelere bildirilir.
- **Bağlantı modeli.** Ağlar, bağlantı (`Wire`) grafiğinin ve tanımlardaki iç bağlantıların
  (breadboard şeritleri, dört bacaklı buton) bağlı bileşenleridir. Ağ birleştirme ve bölme
  kuralları `SHARED_CONTRACT.md` §3’tedir.
- **Tanımlar projeyle taşınır.** Kullanılan her bileşen tanımının anlık görüntüsü proje
  dosyasına gömülür; proje, kütüphane olmadan da açılır ve başka bilgisayara taşınabilir.
- **Modül kaydı.** Her modül bir `NotredaModule` nesnesidir: kimlik, sürüm, hedeflediği sözleşme
  sürümü, yetenekler ve `activate(context)`. Kayıt, sözleşme sürümünü denetler; modül çağrıları
  hataya karşı yalıtılır (bir modülün hatası uygulamayı düşürmez, tanılama paneline yazılır).

## 5. Adaptörler ve entegrasyon katmanı

Adaptörler `apps/desktop/src/adapters/*.adapter.ts` dosyalarıdır; derleme sırasında otomatik
keşfedilir ve tembel yüklenir. Her birinin arkasındaki entegrasyon kodu
`apps/desktop/src/integration/` altındadır.

### 5.1 Bileşen kütüphanesi (`components.adapter.ts`, `integration/components`)

Kütüphanenin katalog ve metadata dosyaları `notreda://app/module-assets/` üzerinden okunur.
`conversion.ts` her bileşeni sözleşmenin `ComponentDefinition` biçimine çevirir ve modüller arası
bağlama tablosunu (`packages/components/src/bindings/componentBindings.ts`) tanımın `extensions`
alanına yazar: hangi simülasyon modeli, hangi sembol, hangi ayak izi, hangi pin eşlemesi.
`capabilities.ts` kütüphane panelindeki dört yetenek göstergesini (3D / SİM / ŞEMA / PCB)
`COMPONENT_SUPPORT_MATRIX.json` dosyasından üretir. Başlangıçta yalnızca katalog okunur;
modeller ve küçük resimler ilk gerektiklerinde yüklenir. Ayrıntı kartındaki 3D önizleme
(`renderer/shell/ModelPreview.tsx`) bileşenin GLB dosyasını ayrı, tembel yüklenen bir betikle çizer;
yalnızca değişiklikte kare çizer ve kart kapanınca WebGL bağlamını bırakır.

**Genişleme paketleri.** Çekirdek kütüphanenin yanında, kendi kataloğu, tanımları, modelleri,
bağlamaları ve lehim desenleri olan paketler yer alır (`packages/components/expansions/<ad>/`;
kurallar: `packages/components/EXPANSION_PACKAGES.md`). Yol:

```
paket (.zip) ──import_expansion.py──► packages/components/expansions/<ad>/   (kaynak; elle düzenlenmez)
                                        │  catalog.json, metadata/, models/, thumbnails/,
                                        │  bindings.json, footprints.json, PACKAGE.json
            npm run expansions ─────────┤  her tanım: toContractDefinition → sözleşme şeması →
            (scripts/build-expansions)  │  dosyalar var mı → her pin numarasının pedi var mı
                                        ▼
                              assets/expansions/index.json + <ad>/definitions/NNN.json (120’şer tanım)
            npm run assets:sync ──────► assets/expansions/<ad>/{models, thumbnails, footprints.json}
```

Çalışma zamanında adaptör iki aşamada yükler: çekirdek kütüphane modüllerle birlikte hazırdır;
`integration/components/expansions.ts` dizin dosyasını okur (içindeki her yolu denetler), tanım
parçalarını arka planda getirir ve kütüphane `onDidChange` ile bir kez yenilenir. Tanımlar
derleme sırasında sözleşme biçimine çevrildiği için açılışta dönüştürme yapılmaz; arayüz yine de
her tanımı sözleşmeye göre denetler (zaman dilimlerine bölünmüş, `renderer/app/services.ts`).
`libraryCatalog.ts` paketleri ve getirdikleri lehim desenlerini tutar. Bir genişleme parçası,
çekirdek kütüphanedeki sabit pin eşleme tablosu yerine **parçanın kendi pin numaralarıyla**
bağlanır (`numbering: 'part'`): sembol pinleri ve ayak izi pedleri aynı numarayı taşır.

**Aile modelleri.** Genişleme paketi simülasyon modeli getirmez. Paket okunurken
(`packages/components/src/expansions/families.ts`) her parça, grubundan ve bacak adlarından
tanınarak motorun genel modellerinden birine bağlanır; bağlama kütüphane kurulurken modelin
kendisiyle denetlenir (bacaklar, parametreler, değer aralıkları) ve destek matrisine
`origin: "family"`, `partData: "unverified"` olarak yazılır. Tanınmayan parça modelsiz kalır ve
simülasyonda adıyla bildirilir. Aynı adımda paket verisindeki bilinen hatalar düzeltilir
(`corrections.ts`) ve LED ailesinin ışık veren malzemesi bildirilir. Böylece bağlama tablosu,
derlenmiş tanım dosyaları (`assets/expansions`) ve uygulamanın gördüğü tanım tek bir kaynaktan çıkar.

### 5.2 3D motoru (`engine3d.adapter.ts`)

Paket, çekirdek için kendi modül nesnesini getirir (`@notreda/engine3d/core`). Motor projeyi
modül bağlamından okur; yerleştirme, taşıma, döndürme, kablo çizme ve silme işlemlerini
çekirdek komutlarına çevirir. Modeller kütüphanenin doğrulanmış GLB dosyalarıdır; motorun varlık
hattı kütüphanenin kendi GLB kuralını (kök düğümde metadata, adlandırılmış pin çapaları,
GPU örneklemeli breadboard delikleri) ve genişleme paketlerinin kuralını (`notreda_component_id`,
`ANCHOR_…` çapaları) okuyacak biçimde genişletilmiştir. Yerleştirilen bir parça istenen yönde
deliklere oturmuyorsa ya da bacaklarını aynı şeritte birleştiriyorsa, kullanıcı yön seçmediği
sürece çeyrek turları da denenir (`placementResolver.ts`). Kütüphane satırı
sürüklendiğinde kabuk görünümün `beginDragPlacement` yöntemini çağırır; önizleme sürüklemeyi
izler ve bırakılınca aynı yerleştirme işlemi (pin yakalama, çarpışma denetimi) uygulanır.

### 5.3 Simülasyon (`simulation.adapter.ts`, `integration/simulation`)

```
çekirdek projesi ─► buildSimulationRequest ─► planRun ─► translateCircuit ─► iş parçacığı (motor)
                    (sözleşme isteği)        (proje ayarları,   (motorun proje         │
                                              ölçü aletleri,     ve istek biçimi)       ▼
3D görünüm ◄─ sözleşme sonucu (şemaya karşı doğrulanır) ◄─ toContractResult / toLiveResult
çalışma tezgâhı (sonuç tabloları, multimetre, osiloskop, lojik analizör) ◄─ motorun ham sonucu
```

- `circuitTranslator.ts` ağları ve bileşenleri motorun biçimine çevirir: bağlama tablosundaki
  pin eşlemesi, parametre eşlemesi, sıcaklık (K → °C), sanal kaynaklar, problar.
- `service.ts` çalıştırmayı yönetir: iptal, duraklatma, canlı kipte değişen değerlerin
  (buton, potansiyometre) çalışan simülasyona aktarılması, yapısal değişiklikte yeniden başlatma.
- **Eskimiş sonuç uygulanmaz:** her sonuç, hesaplandığı devrenin imzasıyla (`signature.ts`)
  saklanır; devre değişmişse sonuç atılır ya da “güncel değil” olarak işaretlenir.
- **Çalıştırılamayan istek motora gönderilmez:** girişi olmayan bir AC taraması ya da kaynağı
  seçilmemiş bir DC taraması için çevirici, eksik olanı çalışma tezgâhının diliyle söyleyen bir
  not üretir (`isBlocked`). Kabuk DC taramasını tanımlayamadığından (devrenin kaynaklarını
  bilmez) seçili analiz projeden okunur ve tarama `planRun` içinde kurulur.
- `spiceExport.ts` aynı çeviriden geçen devreyi motorda derleyip motorun üreteciyle SPICE3
  netlist olarak yazar; kabuğun dışa aktarma kaydına bir biçim olarak eklenir ve ilk kullanımda yüklenir.
- 3D görünüm yalnızca kendisine verilen sonucu gösterir (LED parlaklığı, renk, mil dönüşü);
  hiçbir elektriksel değer üretmez.

### 5.4 Şematik ve PCB (`pcb-schematic.adapter.ts`, `integration/eda`)

Düzenleyiciler **denetimli kipte** çalışır:

```
çekirdek projesi ──projection.ts──► düzenleyicilerin proje biçimi (şema çizimi gerekirse tamamlanır)
        ▲                                         │ kullanıcının düzenlemesi (komut)
        │                                         ▼
   çekirdek komutları ◄──commands.ts── düzenleyicinin kendi indirgeyicisiyle uygulanır,
   (tek geri alma adımı)               iki durum arasındaki fark çekirdek komutlarına çevrilir
```

- Şemada eklenen bileşen projeye eklenir ve tezgâhta “yerleştirilmeyi bekliyor” olarak
  işaretlenir; şemada çizilen hat `logical` bağlantı olur ve 3D çalışma alanında çözülmemiş
  bağlantı olarak listelenir (`unresolved.ts`).
- Fiziksel olarak kurulu bir bağlantıyı koparacak düzenleme reddedilir.
- Karta aktarımda breadboard’lar, atlama kabloları ve pin başlıkları dışarıda bırakılır; ayak izi
  bulunmayan parçalar için kullanıcıdan karar istenir (`reconcile.ts`, aktarım bildirimi).
- 3D PCB görünümünde kütüphane modelleri, pinleri pedlerin üzerine gelecek biçimde yerleştirilir
  (`modelPlacement.ts`). Karta lehimlenmeyen parçaların (kablo pedleri) modeli karta konmaz.
- Düzenleyicilere kütüphanenin şemada çizilebilen bütün parçaları sunulur (1.771); bir parçanın
  adını verdiği lehim deseni, parça projede kullanıldığında düzenleyiciye kaydedilir
  (`library.ts`: `register(def, 'used' | 'offered')`). Kural denetimi ve yönlendirme iş parçacığına
  yalnızca görevin projesinin kullandığı kayıtlar gönderilir.

### 5.5 Devre Kütüphanesi (`main/services/circuitLibraryStore.ts`, `education/`)

Kütüphane **derleme zamanında** üretilir, çalışma zamanında yalnızca okunur:

```
education/src/catalog/*.ts ──npm run circuits──► education/library/
   (tarif: parçalar, yerleşim,   her devre: çekirdek komutlarıyla proje kurulur → yerleşim tarifin
    bağlantılar, metinler,        ağlarını kuruyor mu → uygulamanın çeviricisi + motor → her beklenen
    el hesabı beklentileri)       değer toleransın içinde mi; biri değilse kütüphane yazılmaz
                                  │  index.json (liste, metinler, sonuç tabloları)
                                  │  definitions.json (devrelerin kullandığı tanımlar, bir kez)
                                  │  projects/<id>.json (tanımsız, yalın proje)
        npm run assets:sync ──────► apps/desktop/assets/circuits ──electron-builder──► resources/circuits
```

Ana süreçteki `CircuitLibraryStore` dizini bir kez okur ve şemasına göre denetler; arayüz onu
`circuits.index` IPC çağrısıyla alır (karşılama ekranı ve `CircuitLibraryDialog`). Bir devre
açılırken (`circuits.open`, kimlik ana süreçte düzenli ifadeyle doğrulanır) yalın proje ortak
tanımlarla tamamlanır ve **kullanıcının açtığı her dosyayla aynı doğrulamadan** geçer (şema,
bütünlük, geçiş); sonuç yeni bir proje kimliğiyle, kaydedilmemiş bir kopya olarak oturuma yüklenir.
Kütüphanenin ayrı bir veri modeli yoktur: devre sıradan bir projedir, bu yüzden şema, simülasyon
ve kart çalışma alanları onu başka hiçbir kod yolu olmadan kullanır.

## 6. Veri akışı örneği: “tezgâhta bir kablo çekmek”

1. Kullanıcı kablo aracıyla iki pine tıklar; 3D motoru `connectivity/connect` komutunu gönderir.
2. Çekirdek komutu doğrular, bağlantıyı ekler, ağları yeniden hesaplar, geçmişe bir adım yazar.
3. Aboneler bilgilendirilir: 3D görünüm kabloyu çizer; şematik izdüşümü yeni ağı gösterir;
   kart, değişen ağdaki bakırı işaretler; var olan simülasyon sonucu “güncel değil” olur;
   canlı simülasyon çalışıyorsa yeni ağ listesiyle yeniden başlar.
4. `Ctrl+Z` bu adımların hepsini birlikte geri alır.

## 7. Proje dosyası

`.arclabs`, sözleşmenin `Project` varlığının UTF-8 JSON biçimidir. Kaydetme atomiktir (geçici
dosyaya yaz, diske işle, yeniden adlandır; önceki sürüm `.bak` olarak kalır). Açarken dosya
şemaya ve bütünlük kurallarına karşı doğrulanır; bozuk ya da yeni sürümlü dosya değiştirilmeden
reddedilir. Kaydedilmemiş çalışma, zamanlayıcıyla kurtarma klasörüne yazılır ve bir sonraki
açılışta önerilir.

## 8. Derleme ve paketleme

```
npm run build   →  paketler (sıra: shared, core, engine3d, components, simulation, pcb-schematic)
                →  COMPONENT_SUPPORT_MATRIX.json  →  genişleme paketlerinin tanımları (assets/expansions)
                →  örnek aygıt yazılımları  →  assets/ eşitleme
                →  apps/desktop/dist (Vite: arayüz, ana süreç, önyükleme)
npm run circuits →  education/library (tariflerden; yalnızca tarif, motor ya da tanım değişince)
npm run dist    →  build  →  circuits:check  →  lisans bildirimleri  →  electron-builder  →  release/
```

Paket içeriği: `app.asar` (yalnızca `dist/`), `resources/module-assets` (varlıklar),
`resources/samples` (örnek projeler), `resources/circuits` (devre kütüphanesi), `resources/licenses`.
`node_modules` dağıtılmaz. Electron
sigortaları (fuses) `runAsNode`, `NODE_OPTIONS` ve `--inspect` yollarını kapatır; uygulama
yalnızca bütünlüğü doğrulanan ASAR’dan yüklenir.

## 9. Genişleme

- **Yeni bileşenler:** `packages/components` kataloğuna eklenen bileşen, bağlama tablosuna bir
  satır yazılınca dört çalışma alanında da kullanılabilir. Çok sayıda bileşen **genişleme paketi**
  olarak eklenir (§5.1): `import_expansion.py` ile içe aktarılan paket çekirdek kütüphaneye
  dokunmaz ve `npm run build` ile ürüne girer. Kütüphane 1.793 bileşenle ölçülmüştür: genişleme
  paketi arka planda okunduğu için başlangıç süresi uzamaz; modeller ve küçük resimler
  kullanıldıkça yüklenir. Ek kütüphaneler aynı adaptör arayüzüyle (`listDefinitions`,
  `onDidChange`) ayrı modül olarak da kaydedilebilir.
- **Yeni modüller:** `apps/desktop/src/adapters/` altına bir adaptör dosyası eklemek yeterlidir;
  çekirdeğin başka dosyası değişmez (`adapter.template.txt`).
- **Sözleşme değişiklikleri:** `SHARED_CONTRACT.md` §5 ve §9.
