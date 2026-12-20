# COMPATIBILITY_MATRIX — Entegrasyon Uyumluluk Matrisi

Bu belge, kaynak koda dokunmadan önce yapılan teknik denetimin sonucudur: beş modülün
**gerçekte** ne durumda teslim edildiği, birbirleriyle ve paylaşılan sözleşmeyle nerede
uyuşmadığı ve her uyuşmazlığın nasıl çözüldüğü. “Belgede yazıyor” yeterli sayılmamış; her satır
derleme, test ya da kaynak kod incelemesiyle doğrulanmıştır. Sayılar denetim sırasında bu
bilgisayarda (Windows 11, Node 24.16, ekran ölçeği %125) ölçülmüştür.

Belge, beş kaynak modülün ilk entegrasyonu (0.9.0) için yapılan denetimin kaydıdır ve o hâliyle
korunmuştur: “100 bileşen” PC 3’ün teslim ettiği çekirdek kütüphanedir. 0.10.0’da eklenen
genişleme paketinin (1.690 bileşen) denetimi ve uzlaştırılması `INTEGRATION_REPORT.md` §7’dedir.

## 1. Modüllerin teslim durumu

| | PC 1 çekirdek | PC 2 3D motoru | PC 3 bileşenler | PC 4 simülasyon | PC 5 şematik + PCB |
| --- | --- | --- | --- | --- | --- |
| Paket | `@notreda/core` 0.1.0 | `@notreda/engine3d` 0.2.0 | `@notreda/components` 1.0.0 | `@notreda/simulation` 0.1.0 | `@notreda/pcb-schematic` 0.1.0 |
| Tek başına derleniyor mu | evet | evet | evet | evet | evet |
| Birim testleri (temiz LF kopyada) | 150 / 150 | 417 / 417 | 45 / 45 | 575 / 575 | 285 / 285 |
| Aktarılan kopyada (CRLF) başarısız | sözleşme eşleşme denetimi | 3 test | — | — | 13 test |
| Kendi uçtan uca testleri | pencereyi %125 ölçekte boyutlandıramadı | 28 / 28 | yok | yok | 28 / 29 (1 piksel karşılaştırması %125 ölçekte başarısız) |
| Gerçek uygulama mı | kabuk: evet; dört modül “yüklü değil” | motor: evet; 9 geçici test varlığıyla | kütüphane: evet (100 bileşen) | motor: evet | düzenleyiciler: evet; kendi demo kataloğuyla |
| Diğer modüllerle denenmiş mi | hayır (test ikizleriyle) | PC 1 çekirdeğinin kaynak koduyla (yalnızca test) | hayır | hayır | hayır |
| Yer tutucu / eksik işlev | 3D alan yerine 2B referans ızgarası; örnek projelerin tanımları modelsiz | Blender dışa aktarımı hiç denenmemiş; kendi varlık kuralı | simülasyon, sembol ve ayak izi başvuruları “reference-only” (var olmayan kimlikler) | SPICE yalnızca alt küme; LM386 modeli deneysel | LED ayak izleri doğrulanmamış; 3D model yer tutucu gövdeler |
| Lisans | UNLICENSED, private | UNLICENSED, private | UNLICENSED, private | UNLICENSED, private | UNLICENSED, private |

**CRLF bulgusu.** Modüller, `core.autocrlf=true` olan bir depo üzerinden aktarıldığı için metin
dosyaları CRLF satır sonlarıyla geldi. Üretilen çıktıyı kayıtlı dosyayla bayt bayt
karşılaştıran testler (sözleşme şemaları, örnek projeler, üretim dosyaları) yalnızca bu yüzden
başarısız oluyordu; kod hatası değildi. Bütünleşik çalışma alanı dosyaları olduğu gibi saklar
(`.gitattributes`: `* -text`) ve bu testlerin hepsi geçer.

## 2. Teknoloji ve bağımlılık uyumu

| Bağımlılık | PC 1 | PC 2 | PC 3 | PC 4 | PC 5 | Bütünleşik |
| --- | --- | --- | --- | --- | --- | --- |
| Electron | 45.6.0 | 45.6.0 | — | — | 45.6.0 | 45.6.0 |
| React / React DOM | 19.3.1 | ≥19 <20 (eş) | 19.3.1 | 19.3.1 | ^19 (eş) | 19.3.1 |
| three | 0.187.0 | ~0.187.0 (eş) | 0.187.0 | — | ≥0.170.0 (eş) | 0.187.0 |
| TypeScript | 7.0.2 | 7.0.2 | 7.0.2 | 7.0.2 | 7.0.2 | 7.0.2 (strict) |
| Vite | 8.4.1 | 8.4.1 | 8.4.1 | 8.4.1 | 8.4.1 | 8.4.1 |
| vitest | 5.1.2 | 5.1.2 | 5.1.2 | 5.1.2 | 5.1.2 | 5.1.2 |
| `@types/node` | 24.19.4 | **26.6.11** | **26.6.11** | 24.19.4 | 24.19.4 | 24.19.4 |
| `@vitejs/plugin-react` | **6.3.0** | **6.3.0** | 6.3.1 | **6.3.0** | 6.3.1 | 6.3.1 |
| Çalışma zamanı kitaplıkları | lucide-react, Inter, JetBrains Mono | — | — | avr8js 0.21.1 | clipper-lib 6.4.2, fflate 0.8.3 | hepsi, birer kopya |

Beş modül aynı teknoloji yığınını kullanıyordu; yalnızca iki geliştirme bağımlılığında sürüm
farkı vardı. Kök çalışma alanında her paketin **tek** sürümü kuruludur (tek `package-lock.json`,
394 paket). Uygulamada React’in ve three.js’in birer kopyası bulunur: modüller bunları eş
bağımlılık olarak kullanır.

## 3. Genel arayüzlerin (API) sözleşmeyle uyumu

| Konu | Modülün yaptığı | Sözleşme / çekirdek beklentisi | Çözüm |
| --- | --- | --- | --- |
| PC 2 proje modeli | Bileşende `name`, pin oturmaları `contacts`, kablo uçları `start`/`end` | `reference`, `Wire.kind = contact/jumper`, `from`/`to` | Paketin çekirdek köprüsü (`src/integration/core`); gömülü sözleşme kopyası `@notreda/shared` ile eşitlendi ve bir testle kilitlendi |
| PC 2 simülasyon gösterimi | “Sözleşmede simülasyondan 3D görünüme kanal yok” notuyla ek yöntem | Sonuç çekirdekten geçer | Konak, şemaya karşı doğrulanmış sonucu görünüme verir (`applySimulationResult`); görünüm hiçbir değer üretmez |
| PC 2 varlık biçimi | Sahne `extras.notreda`, `notreda_pin_id` etiketli çapalar | PC 3: kök düğümde `nl_*` alanları, `CP__<pin>__<temas>` adlı çapalar, GPU örneklemeli delikler, malzeme bağlamaları | Motorun varlık hattı iki kuralı da okur (`AssetManager.ts`); kütüphane dosyaları değiştirilmedi |
| PC 3 tanım biçimi | Kendi şeması, kendi kategorileri (`passive`, `prototyping`, …), parametrelerde `unit: "ohm"` | `ComponentDefinition` (14 kategori, `LocalizedText`, SI) | `integration/components/conversion.ts`; 100 tanımın 100’ü şemadan geçer |
| PC 3 başvuruları | `notreda.sym.resistor`, `notreda.fp.R_Axial_…`, simülasyon “reference-only” | PC 4 ve PC 5’in gerçek kimlikleri (`resistor`, `r_axial_p10.16`) | Bağlama tablosu (`packages/components/src/bindings/componentBindings.ts`) |
| PC 4 istek / sonuç | `AnalysisSpec` (`dc`, `transient`, `ac`, `dc-sweep`), kendi `Project` biçimi, °C | `SimulationRequest` (`dc-operating-point`, …), K | `circuitTranslator.ts`, `resultTranslator.ts` |
| PC 4 toprak | Toprak ağı zorunlu değil; yoksa bir düğüm referans seçilir | `groundNetId?` isteğe bağlı | `groundPolicy: 'auto'`; seçilen referans bilgi notu olarak gösterilir |
| PC 4 aygıt yazılımı | Intel HEX metni model parametresi | `firmware[].path` (göreli yol) | HEX metni proje içinde `extensions['@notreda/simulation']` altında saklanır (taşınabilir, dosya yolu yok); yalnızca geçerli HEX kabul edilir |
| PC 5 belgeleri | Zengin kendi şema/PCB biçimi; 14 varsayım (A1–A14) | `SchematicDocument` / `PcbDocument` zarfı | İzdüşüm + komut çevirisi (`integration/eda`); belge zarfın `extensions` alanında |
| PC 5 sahiplik | Tek başına kipte belgelerin sahibi modül | Tek sahip çekirdek | Denetimli kip; her düzenleme çekirdek komutlarına çevrilir |
| PC 5 sembol kataloğu | Yerleşik 111 semboller + demo bileşen tanımları | Kütüphanenin 100 bileşeni | `ModuleOptions.symbols` eklendi; düzenleyici yalnızca kütüphanenin parçalarını sunar |
| PC 5 3D modelleri | Ayak izi tanımındaki model yerleşimi; `resolveModelUrl` yalnızca URL | Kütüphane modellerinin kendi başlangıç noktası ve yönü var | `ModelPlacement` eklendi; yerleşim pin–ped eşlemesinden hesaplanır |

## 4. Kimlik ve pin çakışmaları

| Kimlik uzayı | Örnek | Sayı |
| --- | --- | --- |
| Kütüphane tanımları (PC 3) | `resistor-axial`, `led-5mm`, `board-arduino-uno-r3` | 100 |
| 3D motoru test tanımları (PC 2) | kendi geçici kimlikleri | 9 (ürüne alınmadı) |
| Simülasyon modelleri (PC 4) | `resistor`, `led`, `arduino-uno` | 113 (79’u kullanıma hazır) |
| Semboller (PC 5) | `resistor`, `led`, `ne555` | 111 |
| Ayak izleri (PC 5) | `r_axial_p10.16`, `led_5mm`, `dip8` | 46 (denetimde 35’i doğrulanmıştı; 5 Aralık 2026’da altısı daha doğrulandı: 41) |

Aynı parça dört modülde dört ayrı adla ve çoğu zaman farklı pin adlarıyla geçiyordu (örnek:
direnç uçları kütüphanede `1`/`2`, simülasyon modelinde `a`/`b`; LED’de `anode`/`cathode` her
yerde aynı; Arduino’da kütüphane `d13`, model `D13`). Çakışma şöyle çözüldü:

- Projede **yalnızca kütüphanenin** tanım ve pin kimlikleri saklanır.
- Her bileşen için bağlama tablosunda model, sembol ve ayak izi kimliği ile pin eşlemeleri
  bulunur. Bilinmeyen bir model, sembol ya da ayak izi kimliği derlemeyi durdurur
  (`scripts/generate-support-matrix.mjs`). Eşlemelerin iki tarafı da testlerle denetlenir:
  simülasyon modellerinin bütün pinleri ve parametreleri
  (`tests/integration/simulation-bindings.test.ts`), sembol pinleri ve ayak izi pedleri
  (`tests/integration/eda-library.test.ts`).
- Sonuç: 58 bileşen bir simülasyon modeline, 72 bileşen bir sembole (21’i için ayrıca blok
  sembol üretilir), 66 bileşen bir ayak izine bağlıdır (ilk entegrasyonda 49). Ayrıntı: `COMPONENT_SUPPORT_MATRIX.json`.

## 5. Veri biçimleri ve geçiş gereksinimi

| Veri | Durum | Geçiş |
| --- | --- | --- |
| `.arclabs` proje dosyası (PC 1, şema 1.0.0) | Korundu | Gerekmedi |
| PC 1 örnek projeleri (`led-resistor`, `rc-lowpass`) | Tanımları modelsiz, test amaçlı | Üründen çıkarıldı; kabuk testlerinin sabit verisi oldu. Yerlerine uygulamayla oluşturulmuş dört örnek geldi |
| PC 2 proje biçimi | Yalnızca motorun içinde | Dosyaya yazılmaz |
| PC 3 katalog ve metadata | Olduğu gibi varlık olarak dağıtılır | Çalışma zamanında sözleşme biçimine çevrilir |
| PC 4 proje / sonuç biçimi | Yalnızca çalıştırma süresince | Dosyaya yazılmaz; ayarlar proje uzantısında |
| PC 5 şema / PCB belgeleri | Sözleşme zarfının içinde | Gerekmedi; okunamayan belge ayrı tutulur ve kullanıcıya bildirilir |

## 6. Koordinat ve birim uyumu

| Konu | PC 1 | PC 2 | PC 3 | PC 4 | PC 5 | Sonuç |
| --- | --- | --- | --- | --- | --- | --- |
| Eksenler | sağ el, +Y yukarı | aynı | aynı (glTF) | — | kart: 2B X–Y | uyumlu |
| Uzunluk | mm | mm | metadata mm, GLB m | — | mm | GLB → mm bir kez (× 1000) |
| Dönüş | derece, Euler XYZ | derece | derece | — | derece (90° adımlar) | uyumlu |
| Elektriksel | SI, sıcaklık K | — | SI | SI, sıcaklık °C | — | K → °C adaptörde |
| Model başlangıç noktası | — | oturma düzlemi | oturma düzlemi, pin çapaları | — | ayak izi merkezi | pin–ped hizalaması (65/66 hizalı; bkz. `ACCURACY_REPORT.md`) |

Çift ölçek dönüşümü bulunmadı: 100 modelin sınır kutusu ve pin çapaları metadata’daki
milimetre değerleriyle eşleşir (`packages/components/tests/assets.test.ts`).

## 7. Varlıkların geçerliliği

| Varlık | Sayı | Durum |
| --- | --- | --- |
| GLB modeller | 100 | Hepsi three.js ile yüklenir; birim, yön, sınır kutusu ve pin çapaları doğrulanır |
| Küçük resimler (PNG) | 100 | Hepsi mevcut |
| Bileşen metadata | 100 | Hepsi kütüphanenin şemasından ve sözleşme dönüşümünden geçer |
| Breadboard bağlantı tabloları | 3 | İç şeritler testlerle doğrulanır (ortadaki oluk iki yarıyı ayırır) |
| Blender kaynakları (`.blend`) | PC 3’te | Ürüne dahil edilmedi (çalışma zamanında gerekmez); `ARC_LABS_PC03` içinde korunur |
| Eksik ya da bozuk varlık | 0 | — |

## 8. Lisans ve dağıtım açısından bulgular

| Bulgu | Etki | Durum |
| --- | --- | --- |
| Beş modül de `UNLICENSED` | Ürün lisansı seçilmemiş | Sahibin kararı; seçilmedi |
| Dağıtılan üçüncü taraf kod | MIT, ISC, BSL-1.0, OFL-1.1 | Bildirimler üretilir ve pakete eklenir (`LICENSE_NOTICES.md`) |
| `clipper-lib` lisans dosyası içermiyor | BSL-1.0 metni gerekir | Başlık bildirimi + lisans metni + JSBN bildirimi eklendi |
| Geliştirme bağımlılıklarında MPL-2.0 (lightningcss) | Dağıtılmaz | Engel değil |
| ngspice (PC 4 referans testleri) | Yalnızca geliştirme | Dağıtılmaz |
| Arduino kart ölçülerinin CC BY-SA 4.0 kaynağı | Hukuki değerlendirme gerekir | Açık konu olarak belgelendi |
| GPL / LGPL / AGPL | Yok | — |

Dağıtımı engelleyen bir bağımlılık sorunu bulunmadı.

## 9. Seçilen entegrasyon stratejisi

1. **Kabuk olarak PC 1 kullanıldı.** Modül kaydı, adaptör keşfi ve sözleşme doğrulaması zaten
   bu amaçla tasarlanmıştı; yeniden yapılandırmayı gerektiren bir neden bulunmadı.
2. **npm çalışma alanı.** Beş modül kendi paket kimlikleriyle `packages/` altına alındı; sözleşme
   ayrı bir pakete (`@notreda/shared`) çıkarıldı. Modüller birbirini içe aktarmaz.
3. **Modüller yeniden yazılmadı.** Uyuşmazlıklar adaptör katmanında çözüldü. Modül kaynaklarında
   yalnızca küçük ve belgelenmiş eklemeler yapıldı (bkz. `INTEGRATION_REPORT.md` §3).
4. **Sözleşme 1.0.0 korundu.** Modüle özel veri `extensions` alanında taşınır.
5. **Yinelenen uygulama kabukları üretime alınmadı.** PC 2, PC 4 ve PC 5’in önizleme
   uygulamaları paketlerinde geliştirme aracı olarak kalır; üretim derlemesine girmez.
6. **Beş özgün klasör değiştirilmedi.** Bütün çalışma `ARC_LABS_FINAL` içinde yapıldı.
