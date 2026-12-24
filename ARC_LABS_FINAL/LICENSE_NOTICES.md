# LICENSE_NOTICES — Lisans Bildirimleri

> Bu dosya `npm run licenses` komutuyla **kurulu paketlerden ve gerçek derleme çıktılarından otomatik üretilir**
> (`scripts/generate-license-notices.mjs`). Elle düzenlemeyin; varlık ve araç bölümlerindeki sabit metinler betiğin içindedir.
> Üretim: Arc Labs 0.14.0, 394 kurulu paket incelendi.
> Bu belge hukuki görüş değildir.

## 1. Arc Labs'ın kendi lisansı

**Ürün için bir lisans seçilmemiştir.** Kök `package.json` ve bütün çalışma alanı paketleri `"license": "UNLICENSED"`,
`"private": true` olarak işaretlidir: kaynak kod Arc Labs'a aittir, yayımlanmış bir açık kaynak lisansı yoktur.
Ticari ya da açık kaynak dağıtım lisansını **proje sahibi** belirleyecektir; entegrasyon sırasında bu karar bilinçli olarak verilmemiştir.

## 2. Uygulamayla birlikte dağıtılan üçüncü taraf yazılımlar

Liste, üretim derlemesinin kaynak haritalarından (`apps/desktop/dist`), uygulamanın kullandığı kitaplık derlemelerinin
kaynak haritalarından (`packages/*/dist`) ve stil dosyalarının başvurduğu yazı tiplerinden türetilmiştir.
Tam lisans metinleri `apps/desktop/assets/licenses/THIRD_PARTY_NOTICES.txt` dosyasındadır; bu dosya kurulum paketine
`resources/licenses/` altında eklenir ve uygulamada **Yardım › Lisans Bildirimleri** altında gösterilir.

| Bileşen | Sürüm | Lisans | Kullanım | Pakete girdiği yer |
| --- | --- | --- | --- | --- |
| `@fontsource-variable/inter` | 5.3.0 | OFL-1.1 | Arayüz yazı tipi (Inter; yalnızca Latin ve Latin Extended alt kümeleri) | arayüz yazı tipi |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | OFL-1.1 | Sayısal değerler için eş aralıklı yazı tipi (JetBrains Mono; Latin ve Latin Extended) | arayüz yazı tipi |
| `avr8js` | 0.21.1 | MIT | ATmega328P (Arduino Uno / Nano) işlemci ve çevre birimi emülasyonu | uygulama paketi |
| `clipper-lib` | 6.4.2 | BSL-1.0 | Çokgen kırpma ve öteleme (bakır alanlar, açıklık hesapları); içinde JSBN (Tom Wu) bulunur | @notreda/pcb-schematic kitaplık derlemesi |
| `fflate` | 0.8.3 | MIT | Üretim dosyaları ZIP paketi | @notreda/pcb-schematic kitaplık derlemesi |
| `lucide-react` | 1.86.0 | ISC | Genel arayüz simgeleri | uygulama paketi |
| `react` | 19.3.1 | MIT | Arayüz | uygulama paketi |
| `react-dom` | 19.3.1 | MIT | Arayüz | uygulama paketi |
| `scheduler` | 0.28.0 | MIT | Arayüz (react-dom bağımlılığı) | uygulama paketi |
| `three` | 0.187.0 | MIT | 3D çalışma alanı ve 3D PCB görünümü (WebGL), `examples/jsm` yükleyici ve denetimleri dahil | uygulama paketi |
| `electron` | 45.6.0 | MIT | Çalışma zamanı (Chromium ve Node.js içerir) | kendi lisans dosyalarıyla birlikte |

Lisans yükümlülükleri ve nasıl karşılandıkları:

- **MIT / ISC** (React, three.js, avr8js, fflate, lucide): telif hakkı ve izin bildirimi korunur — `THIRD_PARTY_NOTICES.txt`.
- **Boost Software License 1.0** (clipper-lib): kaynak biçimindeki kopyalarda telif bildirimi ve lisans metni yer almalıdır.
  Paket bir lisans dosyası taşımadığı için kaynak dosyasının başlık bildirimi, Boost lisans metni ve içindeki JSBN
  kitaplığının (Tom Wu) bildirimi `THIRD_PARTY_NOTICES.txt` dosyasına eklenmiştir.
- **SIL Open Font License 1.1** (Inter, JetBrains Mono): yazı tipleri yazılımla birlikte dağıtılabilir; lisans metni ve telif
  bildirimi eklenmiştir. Yazı tipleri tek başına satılmaz ve değiştirilmeden kullanılır ("Reserved Font Name").
- **Electron / Chromium / Node.js**: electron-builder `LICENSE.electron.txt` ve `LICENSES.chromium.html` dosyalarını
  paketlenmiş uygulamanın yanına kopyalar.
- **NSIS** (kurulum programı): zlib/libpng lisansı; kurulum dosyasının dağıtımına izin verir, ek bildirim gerektirmez.

## 3. Uygulamayla dağıtılan varlıklar

| Varlık | Kaynak | Durum |
| --- | --- | --- |
| Çekirdek kütüphanenin 103 bileşeninin GLB modelleri ve küçük resimleri (`assets/models`, `assets/thumbnails`) | PC 3 modülünün Blender betikleriyle üretilmiş özgün geometri (`packages/components/ASSET_PROVENANCE.json`) | Üçüncü taraf model, doku veya CAD dosyası yoktur |
| Bileşen tanımları, pin ve breadboard bağlantı tabloları (`assets/metadata`, `assets/breadboards`) | PC 3; ölçüler ve pin atamaları üretici belgelerine göre doğrulanmıştır | Belgeler kopyalanmamış, yalnızca kaynak gösterilmiştir |
| “NOTREDA Component 0.1.0” genişleme paketinin 1690 bileşeninin GLB modelleri ve küçük resimleri (`assets/expansions/notreda-component-0.1.0/models`, `assets/expansions/notreda-component-0.1.0/thumbnails`) | Paketin kendi parametrik Blender şablonlarından üretilmiş çıktılar; bildirimleri `packages/components/expansions/notreda-component-0.1.0/LICENSE_NOTICES.md` ve `packages/components/expansions/notreda-component-0.1.0/LEGAL_COMPLIANCE.md` dosyalarındadır. 19 modelde düğme, kol ve sürgüler Blender 5.3.0 ile kendi düğümlerine ayrılmıştır (41 düğüm; `packages/components/blender/scripts/split_expansion_controls.py`): geometri, malzemeler ve pin çapaları teslim edilen modelle üçgen üçgen aynıdır, teslim edilen dosyaların özetleri `packages/components/expansions/notreda-component-0.1.0/PACKAGE.json` içinde kayıtlıdır. Diğer modeller bayt düzeyinde değiştirilmeden alınmıştır. Küçük resimler 256 piksel WebP biçimine dönüştürülmüştür | Üçüncü taraf model, doku veya tarama verisi yoktur. Paketin GPL-3.0-or-later lisanslı üretim betikleri (`source/`) çalışma alanına alınmamıştır ve uygulamayla **dağıtılmaz**; Blender çıktıları GPL kapsamına girmez |
| Aynı paketin bileşen tanımları (`assets/expansions/notreda-component-0.1.0/definitions`) ve 389 üretilmiş lehim deseni (`assets/expansions/notreda-component-0.1.0/footprints.json`) | Paketin üst verisinden `packages/components/scripts/import_expansion.py` ile türetilmiştir; lehim desenleri modellerin pin konumlarından ve bacak kesitlerinden üretilir | Teknik veriler yapay zekâ desteğiyle derlenmiştir ve üretici belgeleriyle **doğrulanmamıştır** (paketin kendi beyanı: 1690 × `pending_review`). Uygulama bunu her bileşende belirtir; üretilmiş lehim desenleri “doğrulanmadı” olarak işaretlidir |
| Şematik semboller ve PCB ayak izleri (`assets/symbols`, `assets/footprints`) | PC 5 modülü için özgün olarak çizilmiştir (`packages/pcb-schematic/ASSET_PROVENANCE.json`) | Başka EDA yazılımından kopyalanmamıştır |
| Örnek aygıt yazılımları (`examples/firmware`, AVR çevirici kaynağı ve HEX) | Bu proje için yazılmıştır | — |
| Örnek projeler (`examples/*.arclabs`) | Uygulamanın kendisiyle oluşturulmuştur (`scripts/build-examples.mjs`) | Yalnızca veri |
| Devre kütüphanesi (`education/library`: 226 devre — projeler, Türkçe açıklamalar, hesaplar) | Bu proje için yazılmış tariflerden (`education/src/catalog`) uygulamanın kendi koduyla kurulur; kapsam için bakılan kaynaklar ve parça verilerinin dayandığı belgeler `education/SOURCES.md` dosyasındadır | Hiçbir ders kitabından, öğretim modülünden, uygulama notundan ya da siteden metin, şekil, şema ya da proje dosyası alınmamıştır |
| Uygulama simgesi, logo, kategori piktogramları | PC 1 modülü için özgün olarak üretilmiştir | — |

Sahibin hukuki değerlendirmesine bırakılan noktalar (modüllerin kendi bildirimlerinden aynen aktarılmıştır):

1. **Arduino kart ölçüleri.** Beş Arduino kartının dış hat, montaj deliği, başlık ve parça konumları, Arduino'nun ürün
   sayfalarında CC BY-SA 4.0 ile yayımladığı kart dosyalarından *ölçü referansı* olarak okunmuştur. Hiçbir kart dosyası,
   bakır yerleşimi ya da çizim dahil edilmemiştir; bütün şekiller PC 3'ün kendi betikleriyle üretilir. "Benzer paylaşım"
   koşulunun, kendi şekillerini bu konumlara yerleştiren bir 3D modeli etkileyip etkilemediği **incelenmemiştir**.
2. **Model üzerindeki yazılar** Blender'ın varsayılan yazı tipinden (Bfont; DejaVu Sans / Bitstream Vera türevi, gömmeye izin
   veren lisans) üretilmiş ağ (mesh) hatlarıdır.
3. **Ticari markalar.** Arduino, Raspberry Pi, Espressif/ESP32, STMicroelectronics/STM32, Texas Instruments ve diğer ürün
   adları sahiplerinin markalarıdır; yalnızca modelin karşılık geldiği donanımı belirtmek için kullanılır. Hiçbir logo
   yeniden üretilmemiştir; üreticilerle bir bağ ya da onay ima edilmez.
4. **Yöntem atıfları.** Simülasyon motoru yayımlanmış yöntemlerin (Değiştirilmiş Düğüm Analizi, SPICE2/3 aygıt denklemleri,
   Gilbert–Peierls seyrek LU) özgün uygulamasıdır; SPICE ya da ngspice kaynak kodu içermez.
5. **Tezgâh ölçü aletleri (0.11.0).** Multimetre, osiloskop ve fonksiyon üreteci modelleri PC 3'ün kendi Blender şablonuyla
   (`packages/components/blender/templates/instruments.py`) üretilmiş özgün, markasız geometridir; üzerlerinde yalnızca
   "ARC LABS" yazısı ve işlev adları bulunur. Herhangi bir üreticinin ürününe ait çizim, fotoğraf ya da model kullanılmamıştır.
   Davranış modelleri (giriş direnci, şönt, tetikleme) genel ölçü tekniği bilgisine dayanır; üretici simülasyon modeli içermez.
6. **Arayüz.** PCB ve şematik çalışma alanlarının düzeni, simgeleri ve yeni şematik simgeleri (JFET, tristör, triyak, PTC,
   DIP anahtar, kodlayıcı, ölçü aletleri) bu proje için çizilmiştir; simgeler IEC 60617'deki genel kabul görmüş biçimleri
   izler. Hiçbir ticari EDA yazılımının (Proteus/ARES dahil) kaynak kodu, simgesi, görseli ya da ayırt edici arayüz ögesi
   kopyalanmamıştır; bu yazılımlar yalnızca genel kullanım alışkanlıkları açısından göz önünde tutulmuştur.
7. **Genişleme paketindeki marka ve model adları.** "NOTREDA Component" paketinin 22 laboratuvar aleti modelinden bir kısmı
   gerçek ürün adlarını taşır (Fluke 117 / 87V, Rigol DS1054Z / DG1022Z, Tektronix TBS1052B, Siglent SDS1202X-E, UNI-T UT61E,
   Hakko FX-888D, FeelTech FY6900 vb.). Bu adlar sahiplerinin markalarıdır ve pakette yalnızca modelin hangi ürün sınıfını
   andırdığını belirtmek için kullanılmıştır; modeller paketin kendi şablonlarından üretilmiş genel gövdelerdir (paketin kendi
   bildirimine göre üretici logosu ya da çizimi içermez; bu, bu sürümde ayrıca denetlenmemiştir).
   Bu modeller **ölçüm yapmaz** (ekranlarındaki yazı sabittir). Ticari dağıtımdan önce bu adların ürün içinde kullanımının
   (tanımlayıcı kullanım sınırları içinde kalıp kalmadığının) bir hukukçu tarafından değerlendirilmesi **önerilir**; istenirse
   adlar genel adlarla ("El tipi multimetre", "2 kanallı osiloskop") değiştirilebilir.
8. **Devre kütüphanesi (0.12.0).** Devrelerin topolojileri elektronik öğretiminin ortak yapılarıdır (gerilim bölücü, köprü
   doğrultucu, ortak emiterli yükselteç, 555 kararsız çalışma …); anlatımları, parça değerleri, yerleşimleri ve hesapları bu
   proje için yazılmıştır. Millî Eğitim Bakanlığı öğretim programlarının ve açık ders kitaplarının yalnızca **konu
   başlıklarına** kapsam denetimi için bakılmıştır; içerik alınmamıştır. Kütüphane hiçbir kurum tarafından onaylanmamıştır
   ve bir öğretim programının resmî karşılığı değildir (`education/SOURCES.md`).
9. **Aile modelleri (0.12.0).** Genişleme paketinin parçalarına bağlanan simülasyon modelleri motorun kendi genel
   modelleridir (diyot, BJT, MOSFET, işlemsel yükselteç makrosu, lojik davranış tabloları …); hiçbir üreticinin SPICE modeli,
   alt devresi ya da şifreli modeli kullanılmamış ve dağıtılmamıştır. Parçaya verilen değerler paketin doğrulanmamış
   verisidir; lojik entegrelerin doğruluk tabloları parça numarasının genel kabul görmüş işlevidir.
10. **Üretici verilerinden türetilen sabitler (0.12.0).** DC motorun (FA-130RA) tork ve hız sabitleri üreticinin yayımladığı
    çalışma noktalarından, SIP-9 direnç ağının ayak izi ölçüleri üreticinin veri sayfasındaki ölçülerden hesaplanmıştır.
    Yalnızca sayısal değerler okunmuştur; veri sayfaları, eğrileri ve çizimleri dağıtılmaz.

## 4. Geliştirme ve doğrulama araçları (dağıtılmaz)

Aşağıdaki paketler yalnızca derleme, test ve doğrulama sırasında kullanılır; kurulum paketine girmez
(paket içeriği `dist/` + çalışma zamanı varlıklarıdır, `node_modules` dağıtılmaz).

| Paket | Sürüm | Lisans | Bildiren çalışma alanı |
| --- | --- | --- | --- |
| `@testing-library/dom` | 10.4.2 | MIT | pcb-schematic |
| `@testing-library/react` | 16.3.3 | MIT | pcb-schematic |
| `@types/clipper-lib` | 6.4.0 | MIT | pcb-schematic |
| `@types/node` | 24.19.4 | MIT | components, core, desktop, engine3d, kök, pcb-schematic, simulation |
| `@types/react` | 19.3.3 | MIT | components, desktop, engine3d, pcb-schematic, simulation |
| `@types/react-dom` | 19.3.0 | MIT | components, desktop, engine3d, pcb-schematic, simulation |
| `@types/three` | 0.187.0 | MIT | components, desktop, engine3d, pcb-schematic |
| `@vitejs/plugin-react` | 6.3.1 | MIT | components, desktop, engine3d, pcb-schematic, simulation |
| `ajv` | 8.20.0 | MIT | components, core, desktop, engine3d, kök, pcb-schematic, simulation |
| `eecircuit-engine` | 1.9.0 | MIT | simulation |
| `electron-builder` | 26.18.0 | MIT | desktop |
| `gerber-parser` | 4.2.7 | MIT | pcb-schematic |
| `gerber-plotter` | 4.2.8 | MIT | pcb-schematic |
| `happy-dom` | 21.0.4 | MIT | pcb-schematic |
| `pcb-stackup` | 4.2.8 | MIT | pcb-schematic |
| `playwright-core` | 1.65.2 | Apache-2.0 | desktop, kök |
| `tsx` | 4.23.15 | MIT | kök, pcb-schematic |
| `typescript` | 7.0.2 | Apache-2.0 | components, core, desktop, engine3d, kök, pcb-schematic, shared, simulation |
| `vite` | 8.4.1 | MIT | components, core, desktop, engine3d, kök, pcb-schematic, simulation |
| `vitest` | 5.1.2 | MIT | components, core, desktop, engine3d, kök, pcb-schematic, simulation |

Paket olmayan araçlar:

| Araç | Lisans | Not |
| --- | --- | --- |
| Blender 5.3 | GPL-2.0-or-later | PC 3 varlık üretiminde ve genişleme paketinin modellerinde hareketli parçaların ayrılmasında, resmî Python arayüzüyle kullanılmıştır. GPL, Blender ile üretilen dosyaları kapsamaz; Blender çalışma zamanında gerekmez ve dağıtılmaz |
| ngspice (`eecircuit-engine` içindeki WebAssembly derlemesi) | Ağırlıklı olarak Modified BSD | Yalnızca simülasyon paketinin bağımsız referans karşılaştırma testlerinde; ürünle dağıtılmaz. Dağıtılmak istenirse lisansı ayrıca incelenmelidir |
| `gerber-parser`, `gerber-plotter`, `pcb-stackup` | MIT | Üretim dosyalarının bağımsız doğrulaması (yalnızca testler) |
| Node.js, npm | MIT, Artistic-2.0 | Derleme ve test ortamı |

## 5. Kurulu tüm paketlerin lisans dağılımı

Doğrudan ve dolaylı 394 paketin lisans tanımlayıcıları (`package-lock.json` ve paket bildirimleri):

| Lisans | Paket sayısı |
| --- | --- |
| MIT | 309 |
| ISC | 36 |
| Apache-2.0 | 13 |
| BSD-3-Clause | 10 |
| BlueOak-1.0.0 | 9 |
| BSD-2-Clause | 6 |
| MPL-2.0 | 2 |
| OFL-1.1 | 2 |
| (MIT OR CC0-1.0) | 1 |
| (WTFPL OR MIT) | 1 |
| 0BSD | 1 |
| BSL-1.0 | 1 |
| Python-2.0 | 1 |
| WTFPL | 1 |
| WTFPL OR ISC | 1 |

İzin verici lisanslar (MIT, ISC, Apache-2.0, BSD, 0BSD, BlueOak, OFL, CC0, BSL-1.0, Python-2.0) dışındaki tanımlayıcılar:

| Paket | Sürüm | Lisans | Durum |
| --- | --- | --- | --- |
| `lightningcss-win32-x64-msvc` | 1.33.0 | MPL-2.0 | Yalnızca derleme/test aracı; dağıtılmaz |
| `lightningcss` | 1.33.0 | MPL-2.0 | Yalnızca derleme/test aracı; dağıtılmaz |

Kurulu ağaçta GPL/LGPL/AGPL lisanslı paket yoktur.
MPL-2.0 lisanslı paketler derleme aracının (CSS işleme) platform ikilileridir; yalnızca geliştirme sırasında kullanılır.

## 6. Dağıtımdan önce sahibin karar vermesi gerekenler

- Ürünün dağıtım lisansı (bkz. 1).
- Arduino kart ölçülerinin CC BY-SA 4.0 kaynağına ilişkin değerlendirme (bkz. 3, madde 1).
- Genişleme paketindeki gerçek ürün adlarının (ölçü aleti markaları) üründe kalıp kalmayacağı (bkz. 3, madde 7).
- Kurulum dosyasının kod imzası: **bu derleme imzalanmamıştır** (yetkili sertifika yoktur).
