# SPICE Uyumluluğu (SPICE_COMPATIBILITY)

> **Tam SPICE uyumluluğu İDDİA EDİLMEZ.** Bu modül, belgelenmiş bir SPICE3 alt kümesini içe aktarır ve üretir. Desteklenmeyen
> her öğe `SPICE_UNSUPPORTED` tanılamasıyla açıkça bildirilir; sessizce yok sayılmaz.

## 1. Mimari karar

| Seçenek | Değerlendirme | Karar |
|---|---|---|
| Yerleşik motor + SPICE içe/dışa aktarma katmanı | Bağımlılık yok, çevrimdışı, lisans yükü yok; alt küme desteği | **Seçildi (çalışma zamanı yolu)** |
| ngspice — yerel kitaplık (`libngspice`) | Yerel derleme ve platform ikilileri gerekir; "gereksiz yerel bağımlılık eklemeyin" ilkesine aykırı; dağıtımda lisans metinleri gerekir | Kullanılmadı |
| ngspice — WebAssembly (`eecircuit-engine` 1.9.0, MIT; ngspice 45.2 içerir) | Kurulum gerektirmez; paket boyutu ≈ 41 MB; çalışma zamanında gereksiz | **Yalnızca geliştirme bağımlılığı:** bağımsız referans karşılaştırma testleri |

- `runSpiceNetlist(text)`: netlisti içe aktarır ve **yerleşik motorla** çalıştırır (varsayılan, harici bağımlılık yok).
- `SpiceBackend` arayüzü: harici bir SPICE çekirdeği için belgelenmiş soyutlama (`run(netlist) → vektörler`).
- `createNgspiceBackend()`: `eecircuit-engine` kuruluysa onu bu arayüzle sarar; kurulu değilse `null` döner
  (`SPICE_BACKEND_UNAVAILABLE`). Paket çalışma zamanı bağımlılığı değildir ve dağıtıma dahil edilmez.
- Karşılaştırma testleri (`tests/spice/ngspice-reference.test.ts`): aynı devre yerleşik motorda ve ngspice'te çözülür; ölçülen
  farklar ACCURACY_REPORT.md içindedir.

## 2. Güvenlik

İçe aktarılan netlist yalnızca **veri** olarak işlenir:

- `.control … .endc` blokları ve `.shell`, `.system`, `.exec`, `.python`, `.csparam`, `.codemodel`, `.osdi`, `.pre_osdi`, `.load`,
  `.source` yönergeleri **hiçbir zaman çalıştırılmaz**; `SPICE_FORBIDDEN` hatasıyla reddedilir.
- `.include` / `.inc` / `.lib` dosya sisteminden **okunmaz**. Yalnızca çağıranın verdiği `resolveInclude(path)` geri çağrısı
  (izin verilen proje kaynakları) kullanılır; geri çağrı yoksa veya `null` dönerse yönerge reddedilir. İç içe derinlik sınırı 4.
- Boyut sınırları: 2 MiB metin (`maxBytes` / `maxNetlistBytes`), 20 000 eleman (`maxElements`), alt devre derinliği 16.
- Üretici SPICE modelleri bu depoyla **dağıtılmaz**. Yerleşik ön ayarlar (1N4148, 2N2222 …) tipik eğitim değerleridir, üretici
  modeli değildir. Kullanıcı kendi `.model` kartlarını içe aktarabilir; yeniden dağıtım hakkı kullanıcının sorumluluğundadır.

## 3. Desteklenen sözdizimi (içe aktarma)

Genel: `*` yorum satırları, `;` ve boşlukla ayrılmış `$` satır içi yorumları, `+` devam satırları, büyük/küçük harfe duyarsızlık,
SPICE sayı sonekleri (`f p n u m k meg g t`, birim harfleri yok sayılır), ilk satır başlıktır.

| Eleman | Biçim | Eşlenen model | Not |
|---|---|---|---|
| `R` | `Rxx n1 n2 değer` | `resistor` | |
| `C` | `Cxx n+ n- değer [IC=v]` | `capacitor` | |
| `L` | `Lxx n+ n- değer [IC=i]` | `inductor` | |
| `V`, `I` | `Vxx n+ n- [DC] değer [AC genlik [faz]] [SIN(...) \| PULSE(...) \| PWL(...)]` | `voltage-source` / `current-source` | `SIN(VO VA FREQ TD THETA PHASE)`, `PULSE(V1 V2 TD TR TF PW PER)`, `PWL(t1 v1 …)` |
| `D` | `Dxx n+ n- model` | `diode` | `.model … D(IS N RS CJO VJ M FC TT BV IBV NBV EG XTI TNOM)`; alan çarpanı desteklenmez (1 alınır) |
| `Q` | `Qxx nc nb ne model` | `bjt-npn` / `bjt-pnp` | `.model … NPN/PNP(IS BF BR NF NR VAF VAR IKF IKR ISE NE ISC NC RB RC RE CJE VJE MJE CJC VJC MJC FC TF TR EG XTI TNOM)`; altlık (substrate) düğümü yok sayılır |
| `M` | `Mxx nd ng ns nb model [W= L=]` | `mosfet-n` / `mosfet-p` | **Yalnızca düzey 1**: `VTO KP LAMBDA RD RS` ve `W`/`L` (oran olarak). Sığa ve gövde etkisi parametreleri desteklenmez (bildirilir, yok sayılır); gövde ucu kaynağa bağlı varsayılır; başka düzey verilirse uyarıyla düzey 1 gibi işlenir |
| `E` | `Exx n+ n- nc+ nc- kazanç` | `vcvs` | yalnızca doğrusal |
| `G` | `Gxx n+ n- nc+ nc- gm` | `vccs` | yalnızca doğrusal |
| `F`, `H` | `Fxx n+ n- Vdenetim kazanç` | `cccs` / `ccvs` | denetim akımı bir `V` kaynağından |
| `X` | `Xxx n1 n2 … altdevre` | — | `.subckt` tanımı düzleştirilir (iç içe; derinlik sınırı 16) |

| Yönerge | Destek |
|---|---|
| `.title`, `.end` | ✓ |
| `.model` | ✓ (D, NPN, PNP, NMOS, PMOS düzey 1); bilinmeyen parametreler `SPICE_UNSUPPORTED` ile bildirilir ve yok sayılır |
| `.subckt` / `.ends` | ✓ (parametresiz alt devreler) |
| `.param ad=değer` | ✓ yalnızca sayısal sabitler; `{ad}` yerine koyma. **İfade değerlendirme yok.** |
| `.op`, `.dc kaynak başlangıç bitiş adım`, `.ac dec\|oct\|lin n fstart fstop`, `.tran tstep tstop [tstart [tmax]] [UIC]` | ✓ → `SimulationRequest` listesi |
| `.options` | `reltol`, `abstol`, `vntol`, `gmin` aktarılır; diğerleri yok sayılır |
| `.temp` | ✓ (devre sıcaklığı) |
| `.include`, `.inc`, `.lib` | yalnızca `resolveInclude` geri çağrısıyla |
| `.save`, `.print`, `.plot`, `.probe`, `.meas`, `.four`, `.width`, `.backanno` | yok sayılır (çıktı yönergeleri) |

## 4. Desteklenmeyenler (açıkça bildirilir)

- `.ic`, `.nodeset`, `.global`, `.func`, `.step`, `.noise`, `.tf`, `.sens`, `.pz`, `.disto` → `SPICE_UNSUPPORTED`
- Davranışsal kaynaklar (`B`), doğrusal olmayan `E/G` (POLY, TABLE, VALUE=), iletim hatları (`T`, `O`), karşılıklı endüktans (`K`),
  anahtarlar (`S`, `W`), JFET (`J`), MESFET (`Z`), XSPICE kod modelleri (`A`), Verilog-A / OSDI
- MOSFET düzey 2/3, BSIM ve diğer gelişmiş modeller; BJT alt taban eklemi; sıcaklık taraması
- `.param` ifadeleri, parametreli alt devreler (`PARAMS:`), `.lib` bölüm seçimi
- Kaynak işlevleri `EXP`, `SFFM`, `AM`
- Çıktı denetimi ve ölçüm yönergeleri (`.meas` sonuçları üretilmez)

## 5. Netlist üretme — `generateSpiceNetlist(compiled, options?)`

Derlenmiş analog devrenin **ilkel elemanlarından** (motorun gerçekten çözdüğü denklemlerin kaynağı) SPICE3 uyumlu netlist yazar:
R, C, L, bağımsız/bağımlı kaynaklar, diyot, BJT, MOSFET (düzey 1) ve çözümlenmiş `.model` kartları. Modelin iç yapısı (seri
dirençler, iç düğümler) olduğu gibi yansır; böylece aynı devre harici bir SPICE'ta çalıştırılıp karşılaştırılabilir.

- SPICE karşılığı olmayan davranışsal elemanlar (makro işlemsel yükselteç, NE555, röle, motor, karma sinyal köprüleri, CV/CC kaynak)
  **atlanır**, `SPICE_UNSUPPORTED` ile bildirilir ve `complete: false` döner.
- Çıktı yalnızca ASCII karakter içerir (düğüm ve eleman adları `nodeNames` / `elementNames` eşlemeleriyle geri izlenir).
- İstenirse analiz yönergesi (`.op`, `.dc`, `.ac`, `.tran`) eklenir.

## 6. Model parametresi eşlemesi ve doğrulama

- `.model` parametre adları yerleşik model parametrelerine eşlenir (takma adlar: `CJ0→CJO`, `VA→VAF`, `VB→VAR`, `IK→IKF`,
  `PE→VJE`, `PC→VJC`, `ME→MJE`, `MC→MJC`).
- Her parametre modelin şemasına göre doğrulanır (tür, aralık); geçersiz değer `PARAM_INVALID` hatasıdır.
- Eşlenemeyen eleman türü, yönerge veya parametre → `SPICE_UNSUPPORTED`; sözdizimi hatası → `SPICE_SYNTAX` (satır numarasıyla).

## 7. Doğruluk sınırlamaları

- Yerleşik aygıt denklemleri SPICE3'ün diyot, Gummel–Poon ve düzey 1 MOSFET denklemlerini izler; ngspice ile ölçülen farklar
  ACCURACY_REPORT.md "Bağımsız benzetici karşılaştırması" bölümündedir (DC'de 10⁻⁷ göreli mertebesi; fark, fiziksel sabitlerin
  farklı CODATA sürümlerinden kaynaklanır).
- Karşılaştırma sınırlı sayıda devreyi kapsar: DC (Wheatstone köprüsü, 1N4148 ileri kutuplama, ters kırılmalı düzenleyici, 2N2222
  kutuplama, 2N3906 doymuş anahtar, 2N7000 / BS250 anahtarlar), geçici durum (yarım dalga doğrultucu, RLC basamak yanıtı) ve AC
  (RLC bant geçiren süzgeç, 2N2222 ortak yayıcılı yükselteç kazancı). Bu, genel bir ngspice eşdeğerliği kanıtı değildir.
- Varsayılan toleranslar SPICE'tan sıkıdır (`reltol` 10⁻⁶); zaman adımı denetimi farklı olduğundan geçici durum örnek noktaları
  birebir aynı değildir.

## 8. Derleme gereksinimleri ve lisans

- Çalışma zamanı: ek gereksinim yok.
- Geliştirme (referans testleri): `npm ci` ile gelen `eecircuit-engine`; yerel derleme gerekmez. Kurulu değilse
  `ngspice arka ucu kullanılabilir` testi BAŞARISIZ olur ve karşılaştırma testleri atlanır (sessizce geçmez).
- Lisans yükümlülükleri: `LICENSE_NOTICES.md`.
