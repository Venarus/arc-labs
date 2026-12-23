# Sayısal Yöntemler (NUMERICAL_METHODS)

Bu belge motorun gerçekten uyguladığı yöntemleri anlatır. Ölçülen hata değerleri `ACCURACY_REPORT.md` içindedir.

## 1. Formülasyon: Değiştirilmiş Düğüm Analizi (MNA)

Bilinmeyen vektörü `x = [v₁ … v_N, i₁ … i_M]`: toprak dışındaki düğüm gerilimleri ve akımı açıkça gereken dalların akımları
(bağımsız/bağımlı gerilim kaynakları, bobinler, ideal kısa devreler, akım denetimli kaynakların denetim dalları).

- Düğüm satırları Kirchhoff akım yasasıdır (düğümden çıkan akımların toplamı = 0).
- Dal satırları elemanın gerilim denklemidir (ör. `v₊ − v₋ − R_s·i = V`), yani Kirchhoff gerilim yasası ve eleman bağıntısı.
- Doğrusal sistem `A·x = b`; doğrusal olmayan elemanlar her Newton yinelemesinde doğrusallaştırılmış eşdeğerlerini
  (iletkenlik + eşdeğer akım kaynağı) damgalar.

Uygulama (`src/solver/matrix.ts`): elemanlar kurulumda `(satır, sütun)` için **tutamaç** alır ve yüklemede doğrudan `A[tutamaç] += g`
yazar; karma tablo araması yoktur. Toprak içeren girdiler tek bir kukla girdiye eşlenir (dalsız damgalama). Matris deseni tüm
Newton yinelemelerinde, zaman adımlarında ve frekans noktalarında yeniden kullanılır.

## 2. Doğrusal çözücüler (`src/math`)

| Çözücü | Kullanım | Yöntem |
|---|---|---|
| Yoğun LU | `n ≤ denseThreshold` (varsayılan 40) | Kısmi pivotlamalı LU (gerçek ve karmaşık) |
| Seyrek LU | daha büyük sistemler | CSC depolama; `A + Aᵀ` deseni üzerinde en küçük derece sıralaması; eşik kısmi pivotlamalı sol-bakışlı (Gilbert–Peierls) LU |

- **Pivotlama:** sütundaki en büyük öğeye göre `pivotRelativeTolerance` (10⁻³) eşiğini sağlıyorsa köşegen tercih edilir (seyrekliği
  korur); aksi halde en büyük öğe seçilir.
- **Tekillik algılama:** pivot büyüklüğü `pivotAbsoluteTolerance` (10⁻¹³, ölçeklenmiş) altına düşerse çözüm reddedilir ve
  `NUM_SINGULAR_MATRIX` tanılaması, ilgili bilinmeyenin (düğüm / dal) adıyla birlikte döner.
- **Yeniden ayrıştırma (`refactor`):** aynı desen ve pivot sırasıyla yalnızca sayısal ayrıştırma; pivot bozulursa tam ayrıştırmaya
  dönülür. Newton yinelemeleri ve zaman adımları arasında simgesel işin tekrarını önler.
- **Artık denetimi:** her çözümden sonra `|A·x − b|` hesaplanabilir (`RealLinearSystem.residual`); Newton yakınsama ölçütünün parçasıdır.
- İki çözücü bağımsız uygulamalardır ve testlerde birbirini çapraz doğrular (aynı devre `solver: 'dense'` ve `'sparse'` ile).

Kaynak: J. R. Gilbert, T. Peierls, "Sparse partial pivoting in time proportional to arithmetic operations", SIAM J. Sci. Stat.
Comput. 9 (1988). Kod, yayımlanmış algoritmanın özgün uygulamasıdır; başka bir kitaplıktan kopyalanmamıştır.

## 3. Doğrusal olmayan çözüm: Newton–Raphson (`src/solver/analogSystem.ts`)

Yakınsama, üç koşulun **birlikte** sağlanmasıdır:

1. `|Δx_i| ≤ reltol·max(|x_i|, |x_i^önceki|) + mutlak tolerans` (gerilimler için `vntol`, akımlar için `abstol`),
2. bu yinelemede hiçbir eleman gerilim sınırlaması uygulamamış olmalı,
3. çözüm noktasında yeniden değerlendirilen **gerçek** (doğrusallaştırılmamış) eleman denklemlerinin artığı küçük olmalı.

Böylece raporlanan çözüm, Kirchhoff yasalarının artığıyla doğrulanmıştır (`convergence.residualNorm`).

Sönümleme ve taşma koruması (`src/solver/limiting.ts`): eklem gerilimi sınırlaması (`pnjlim`), FET gerilimi sınırlaması
(`fetlim`, `limvds`), taşma korumalı üstel (büyük argümanlarda doğrusal devam). Bunlar SPICE literatüründeki (Nagel, 1975)
kuralların özgün uygulamalarıdır.

## 4. DC çalışma noktası (`src/analysis/dc`)

Strateji sırası:

1. **Doğrudan Newton** (`maxDcIterations`, varsayılan 200).
2. **gmin adımlama:** tüm düğümlere toprağa büyük bir iletkenlik eklenir, çözülür, iletkenlik adım adım `gmin` düzeyine indirilir.
3. **Kaynak adımlama:** bağımsız kaynaklar 0'dan anma değerine kademeli yükseltilir.
4. **Sahte geçici çözüm** (pseudo-transient continuation, `AnalogSystem.relax`): her düğüm önceki değerine bir iletkenlikle
   bağlanır; iletkenlik her başarılı adımda küçültülür, başarısızlıkta büyütülür ve sonunda tamamen kaldırılır. Akım sınırlı
   kart beslemeleri gibi S biçimli özeğrilerde Newton iki nokta arasında salındığında kullanılır. Aynı yöntem, geçici durum
   analizinde en küçük adımda bile yakınsanamazsa son çare olarak devreye girer.

Kullanılan strateji sonuçta bildirilir (`convergence.method`: `linear`, `newton`, `gmin-stepping`, `source-stepping`,
`pseudo-transient`) ve yardım
gerektiğinde `NUM_CONVERGENCE_AID` bilgi kaydı eklenir. Hiçbiri yakınsamazsa durum `failed`, tanılama `NUM_NO_CONVERGENCE`
("Simülasyon yakınsamadı") olur; uydurma sonuç döndürülmez.

- **Boşta düğümler:** toprağa DC yolu olmayan düğümler bağlantı analizinde bulunur (`CONN_FLOATING_NODE`) ve sistemi tekil
  yapmamaları için `floatingNodeConductance` (10⁻¹² S) ile toprağa bağlanır.
- **Gerilimi belirlenmemiş düğümler** (beslemesi bağlanmamış bir tümdevrenin iç düğümleri gibi) bağlantıya bakılarak
  bulunamaz; ancak çözüm sırasında tekil matris olarak ortaya çıkar. Bu durumda `AnalogSystem.retryTied` bütün düğümleri
  bir kez `floatingNodeConductance` ile toprağa bağlayıp yeniden dener. İşe yararsa bağ analiz boyunca kalır ve
  `CONN_LOOSE_NODE` bilgisi sorunlu bacağı adıyla bildirir; yaramazsa (ideal kaynak döngüsü) bağ geri alınır ve
  `NUM_SINGULAR_MATRIX` hatası olduğu gibi kalır. Tekil olmayan devrelerin sonucuna dokunulmaz.
- **Çakışan ideal gerilim kaynakları** (paralel farklı kaynaklar, kaynak döngüleri) yapısal olarak algılanır (`SRC_VOLTAGE_CONFLICT`).
- **DC taraması:** kaynak değeri adım adım değiştirilir; her nokta bir önceki çözümden başlatılır (süreklilik).
- **Sonuç büyüklükleri:** düğüm gerilimleri, bacak akımları (bacaktan bileşenin içine), bileşen gücü, kaynak akımı/gücü ve
  kaynağın gördüğü eşdeğer direnç `V/I`, toplam harcanan ve verilen güç.

## 5. AC küçük sinyal analizi (`src/analysis/ac`)

1. DC çalışma noktası bulunur.
2. Doğrusal olmayan elemanlar bu noktada doğrusallaştırılır (küçük sinyal iletkenlikleri, eklem ve difüzyon sığaları).
3. Her frekansta karmaşık sistem `(G + jωC)·X = B` çözülür (yoğun veya seyrek karmaşık LU).

Tarama: doğrusal, onluk (dekat) ve oktav. Çıktı: her sonda için gerçek/sanal, genlik, dB ve faz (derece); istenirse aktarım işlevi
`H = V_çıkış / V_giriş`; −3 dB kesim frekansları ve rezonans (tepe/çentik frekansı, −3 dB bant genişliği, `Q = f₀/BG`) ızgara
noktaları arasında ara değerleme ile bulunur.

**Bu analiz doğrusallaştırılmış küçük sinyal yanıtıdır;** kırpma, doyma ve harmonik bozulmayı göstermez. Büyük sinyal davranışı
için geçici durum analizi kullanılır.

## 6. Geçici durum analizi (`src/analysis/transient`)

- **Tümlev:** yamuk kuralı (varsayılan) veya geri Euler. Başlangıçta ve her süreksizlikten sonra ilk adım geri Euler ile atılır
  (yamuk kuralının sayısal çınlamasını sönümler).
- **Eşlik modelleri:** kondansatör `i = C·dv/dt` → `g_eş = a_g·C` ve geçmiş terimi; bobin dal akımı bilinmeyeniyle; doğrusal olmayan
  yükler (eklem sığaları) yük tabanlı tümlevle.
- **Başlangıç:** `operating-point` (DC çözümü) veya `initial-conditions` (kondansatör gerilimleri / bobin akımları verilen
  değerlerde tutulur; çok küçük bir geri Euler adımıyla tutarlı t = 0⁺ çözümü bulunur).
- **Uyarlamalı adım (yerel kesme hatası):** çözüm ile polinom öngörücü arasındaki farktan kestirilir (Milne düzeneği):
  - geri Euler: `LTE ≈ (x − x_ö)·h / (2h + h₁)`
  - yamuk: `LTE ≈ (x − x_ö)·h² / (h² + 2(h + h₁)(h + h₁ + h₂))`
  - `oran = max |LTE_i| / (lteReltol·|x_i| + lteAbstol)`; yeni adım `h·min(2, max(0,3, 0,9·oran^(−1/(p+1))))`.
- **Durum değişkenleri ve cebirsel bilinmeyenler:** LTE yalnızca zaman türevi içeren denklemlere bağlı bilinmeyenlerde adımı
  **reddeder** (oran > 1). Bu bilinmeyenler, matrisin iki farklı tümlev katsayısıyla damgalanıp karşılaştırılmasıyla otomatik
  bulunur. Cebirsel bilinmeyenler her zaman noktasında Newton ile tam çözüldüğünden tümlev hatası taşımaz; yalnızca dalga biçimi
  çözünürlüğü için bir sonraki adımı sınırlar. (Bu ayrım, bellek içermeyen devrelerdeki hızlı mantık geçişlerinin gereksiz
  adım reddi üretmesini önler.)
- **Kırılma noktaları:** kaynak dalga biçimlerinin köşeleri (darbe kenarları, PWL noktaları), zamanlanmış etkileşimler ve sayısal
  çekirdek olayları adım sınırıdır; adım bu noktalara tam oturtulur. Kaynaklar ayrıca en büyük adımı sınırlar (sinüs: periyot/40).
- **Ayrık olay konumlama:** eşik geçişleri (karşılaştırıcı, 555, röle, mantık girişi) adım içinde doğrusal kestirimle konumlanır;
  adım olay anına (tolerans: `max(10·h_min, 10⁻¹⁰·t_bitiş)`) inceltilir, durum değişikliği kabul edilen adımda uygulanır ve
  tümlev yeniden başlatılır.
- **Newton her adımda:** yakınsamazsa adım küçültülür; `minStep` (varsayılan `10⁻¹³·t_bitiş`) altına düşülürse
  `NUM_TIMESTEP_TOO_SMALL` ile durulur. Çözüm büyüklüğü 10¹⁵'i aşarsa `NUM_INSTABILITY` bildirilir.
- **Sınırlar:** `maxTimeSteps`, `maxWallTimeMs` aşılırsa o ana kadarki dalga biçimiyle `partial` sonuç ve `LIMIT_EXCEEDED` döner.
- **Bellek:** dalga biçimi kaydı sabit kapasitelidir. `decimate`: kapasite dolunca örnekler ikide bire indirilir (tüm geçmiş, azalan
  çözünürlük; `WAVEFORM_DECIMATED`); `ring`: yalnızca son pencere. Bellek = (sinyal + 1) · kapasite · 8 bayt.

## 7. Aygıt denklemleri (özet)

| Aygıt | Model | Not |
|---|---|---|
| Diyot | Shockley `I = I_s(e^{V/(nV_t)} − 1)` + seri direnç + eklem/difüzyon sığası + ters kırılma | `I_s` sıcaklık ölçeklemesi (`E_g`, `XTI`) |
| LED | Anma noktasından (`V_f`, `I_f`) türetilen `I_s` ile diyot | basitleştirilmiş eğitim modeli |
| Zener | İleri diyot + anma noktasına oturtulmuş ters kırılma, dinamik empedans | |
| BJT | Gummel–Poon taşıma modeli (ileri/ters kazanç, Early etkisi, yüksek akım düşüşü, kaçak eklemler, omik dirençler, sığalar) | |
| MOSFET | SPICE düzey 1 (Shichman–Hodges): kesim / triyot / doyma, kanal boyu modülasyonu, gövde diyodu, sabit sığalar | |
| İşlemsel yükselteç | Davranışsal makro model: tek kutup, dönüş hızı (tanh giriş katı), yumuşak çıkış kıskacı, çıkış akım sınırı | `src/models/elements/opamp.ts` |
| NE555, röle | Sürekli + ayrık durumlu karma eleman; olay konumlama | `src/models/elements/hybrid.ts` |
| DC motor | `V = R·i + L·di/dt + k_e·ω`, `J·dω/dt = k_t·i − b·ω − T_yük` (ek durum değişkeni ω) | |
| Güç kaynağı (CV/CC) | Sabit gerilim / sabit akım tümleyenlik koşulu (Fischer–Burmeister) | |

Fiziksel sabitler CODATA 2018 tam değerleridir; ısıl gerilim `V_t = kT/q`, anma sıcaklığı 25 °C.

## 8. Sayısal mantık (`src/digital`)

- Dört değerli mantık (L, H, X, Z); zaman tam sayı pikosaniye; olaylar (zaman, sıra numarası) ile sıralanır → tam belirlenimci.
- Aynı andaki olaylar delta çevrimleriyle işlenir; sıfır gecikmeli geri besleme `maxDeltaCycles` ile sınırlanır
  (`DIG_UNSTABLE_LOOP`); toplam olay sayısı `maxDigitalEvents` ile sınırlanır (`DIG_EVENT_LIMIT`).
- Eylemsiz (inertial) gecikme: gecikmeden kısa darbeler bastırılır.
- Çok sürücülü ağlar çözümleme işleviyle birleştirilir; çakışan güçlü sürücüler X üretir (`DIG_OUTPUT_CONFLICT`); zayıf sürücüler
  (çekme dirençleri) güçlü sürücüye yenilir.
- Başlangıçta ağ sıfır gecikmeli "yerleşme" kipinde kararlı duruma getirilir; ardışıl aygıtlar bu sırada kenar algılamaz.

## 9. Karma sinyal eşzamanlaması (`src/mixed-signal`)

- Zamanın sahibi analog motordur; analog adım, sayısal çekirdeğin bir sonraki olay zamanını aşamaz; çekirdek analog zamanın
  önüne geçmez.
- **Analog → sayısal:** ideal eşik algılayıcı; `V_IL = vilRatio·V_CC`, `V_IH = vihRatio·V_CC`; aradaki bölgede önceki seviye
  korunur (histerezis). Geçiş anı adım içinde konumlanır.
- **Sayısal → analog:** besleme raylarına referanslı Thévenin sürücü, `V_th = α·V_CC + (1 − α)·V_GND`, seri çıkış direnci; seviye
  değişiminde α, `transitionTime` süresince doğrusal değişir. Yüksek empedansta iletkenlik `gmin` düzeyine iner. Sürücü akımı
  besleme ve toprak bacaklarından geçer (akım korunur).
- **DC:** giriş seviyeleri çözümden okunur, çekirdek gecikmesiz yerleştirilir, çıkışlar güncellenir; durum değiştikçe çözüm yinelenir.
- **Sınırlamalar:** X seviyesi analog sınırdan yayılmaz (X çıkışı orta ray olarak sürülür); giriş akımı ve kapasitesi yoktur;
  eşikler ideal karşılaştırmadır. Karmaşık karma sinyal devreleri (ADC/DAC tümdevreleri, PLL vb.) için doğrulama yapılmamıştır.

## 10. Varsayılan toleranslar (`src/shared/options.ts`)

| Seçenek | Varsayılan | Anlam |
|---|---|---|
| `reltol` | 10⁻⁶ | Newton göreli tolerans (SPICE varsayılanı 10⁻³'ten sıkı) |
| `vntol` / `abstol` | 10⁻⁶ V / 10⁻¹² A | mutlak toleranslar |
| `gmin` | 10⁻¹² S | eklemlere paralel en küçük iletkenlik |
| `floatingNodeConductance` | 10⁻¹² S | boşta ve gerilimi belirlenmemiş düğümlerin toprağa bağlandığı iletkenlik (0: bağlanmaz) |
| `maxDcIterations` / `maxTransientIterations` | 200 / 30 | Newton yineleme sınırları |
| `lteReltol` / `lteAbstol` | 10⁻⁴ / 10⁻⁶ | yerel kesme hatası toleransları |
| `denseThreshold` | 40 | yoğun ↔ seyrek çözücü eşiği |
| `temperatureC` | 25 °C | devre sıcaklığı |

Tüm seçenekler istek başına (`SimulationRequest.options`) veya motor oluşturulurken değiştirilebilir; geçersiz değerler
`REQUEST_INVALID` ile reddedilir.
