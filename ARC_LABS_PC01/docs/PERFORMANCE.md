# Performans ölçümleri

Bu belgedeki her değer bu bilgisayarda **ölçülmüştür**; tahmin veya hedef değer içermez.
Ham veri: [`tests/results/performance.json`](../tests/results/performance.json).
Ölçümü yinelemek için: `npm run measure` (yaklaşık 1 dakika).

## Ölçüm koşulları

| | |
| --- | --- |
| Bilgisayar | 12th Gen Intel(R) Core(TM) i5-12400, 12 mantıksal çekirdek, 7,3 GB RAM |
| İşletim sistemi | Windows 10 Pro x64 (Windows_NT 10.0.19045) |
| Ölçüm zamanı | 02.12.2026 12:52 (yerel saat) |
| Derleme | Üretim derlemesi (`dist/`), paketlenmemiş; Electron 45.6.0 |
| Pencere | 1440 × 900, ekran dışında ve odaksız (kullanıcının çalışmasını bölmemek için) |
| Profil | Her çalıştırmada boş kullanıcı profili |
| Yineleme | 5 çalıştırma; tabloda tek tek değerler ve ortanca |
| Arka plan | Bilgisayar ölçüm sırasında başka uygulamalarla (tarayıcı, IDE) kullanımdaydı; değerler "sessiz makine" ölçümü değildir |

Ölçüm yöntemi (`scripts/measure-performance.mjs`):

- **Uygulama hazır / pencere hazır:** ana süreç, işletim sisteminin bildirdiği süreç oluşturma
  zamanından (`process.getCreationTime()`) `app.whenReady()` ve pencerenin `ready-to-show`
  olayına kadar geçen süreyi kendisi kaydeder.
- **Karşılama ekranı görünür:** test sürücüsünün uygulamayı başlatmasından karşılama ekranının
  DOM'da görünmesine kadar geçen duvar saati süresi (sürücünün bağlanma süresi dahildir).
- **Bellek:** `app.getAppMetrics()` ile tüm uygulama süreçlerinin (ana süreç, GPU, ağ hizmeti,
  arayüz) çalışma kümesi (working set) toplamı. Paylaşılan sayfalar her süreçte ayrı
  sayıldığından gerçek fiziksel kullanım bu toplamdan düşüktür.
- **CPU:** aynı süreçlerin `percentCPUUsage` toplamı; 3 saniyelik boşta bekleme aralığında,
  **tek çekirdeğin yüzdesi** olarak.

## Başlangıç süresi, bellek ve boşta CPU

| Çalıştırma | Uygulama hazır (ms) | Pencere hazır (ms) | Karşılama görünür (ms) | Bellek – karşılama (MB) | CPU – karşılama (%) | Bellek – çalışma alanı (MB) | CPU – çalışma alanı (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 77 | 254 | 388 | 355,8 | 0,13 | 386,5 | 0,71 |
| 2 | 84 | 237 | 332 | 353,2 | 0,19 | 383,1 | 0,36 |
| 3 | 103 | 262 | 357 | 352,7 | 0,17 | 382,8 | 0,35 |
| 4 | 96 | 260 | 358 | 357,4 | 0,17 | 387,0 | 0,31 |
| 5 | 90 | 254 | 356 | 356,0 | 0,26 | 385,9 | 0,35 |
| **Ortanca** | **90** | **254** | **357** | **355,8** | **0,17** | **385,9** | **0,35** |

- Süreç sayısı her çalıştırmada 4 (ana süreç, GPU süreci, ağ hizmeti, arayüz). Uygulama
  kendi başına ek arka plan süreci başlatmaz.
- "Çalışma alanı" sütunları, gömülü *LED ve Akım Sınırlama Direnci* örneği açıkken ve 3D motoru
  **yokken** (2D referans ızgarası) ölçülmüştür.
- Pencere hazır süresi 237–262 ms, karşılama ekranı 332–388 ms aralığında
  kalmıştır. Aynı gün içindeki bir önceki ölçüm dizisinde ortancalar 377 ms ve 508 ms idi.
  Farkın nedeni ayrıca incelenmedi; olası etkenler bilgisayarın o andaki yükü ve iki ölçüm
  arasındaki küçük kod değişikliğidir (veri klasörünün çözümlenmesi).

### Paketlenmiş uygulama — tek gözlemler

Paketlenmiş uygulamanın (`release\win-unpacked\NOTREDA Labs.exe`, donanım hızlandırma açık) üç
açılışından alınan değerler. Her hücre **tek** ölçümdür; koşullar farklı olduğundan sütunlar
birbiriyle ve yukarıdaki tabloyla istatistiksel olarak karşılaştırılamaz.

- **A — canlı önizleme (12:21):** kullanıcının ekranında, bir önceki paketle; pencere ekranı
  kaplamış (1920 × 1050), boş yeni proje açık.
- **B — son paketin denetimi (13:03):** teslim edilen son paketle; kullanıcının çalışmasını
  bölmemek için görüntülenmeyen ayrı bir Windows masaüstünde, 1440 × 900 pencere, karşılama
  ekranı. O sırada bilgisayarda bir oyun çalışıyordu.
- **C — son paketle canlı önizleme (13:06):** kullanıcının ekranında, karşılama ekranı; bellek
  açılıştan yaklaşık 5 saniye sonra okundu.

| Ölçüm | A | B | C | Kaynak |
| --- | --- | --- | --- | --- |
| Uygulama hazır | 104 ms | 352 ms | 76 ms | uygulama günlüğü (`logs\notreda.log`) |
| Pencere hazır | 387 ms | 829 ms | 246 ms | uygulama günlüğü |
| İlk çizim (sayfa zamanı) | 205 ms | 506 ms | 193 ms | uygulama günlüğü |
| Çalışma kümesi toplamı (4 süreç) | 468,6 MB | 351,6 MB | 369,7 MB | işletim sistemi (`Win32_Process`) |
| — ana süreç | 104,8 MB | 101,9 MB | 106,6 MB | işletim sistemi |
| — GPU süreci | 188,6 MB | 121,1 MB | 136,9 MB | işletim sistemi |
| — ağ hizmeti | 41,8 MB | 43,2 MB | 41,7 MB | işletim sistemi |
| — arayüz | 133,4 MB | 85,4 MB | 84,5 MB | işletim sistemi |
| Özel bellek (private bytes) toplamı | 330,2 MB | ölçülmedi | ölçülmedi | işletim sistemi |

A sütunundaki daha yüksek toplamın kaynağı GPU ve arayüz süreçleridir: o ölçümde pencere ekranı
kaplıyordu ve içinde referans ızgarasıyla bir proje açıktı.

## Paket boyutları

| Parça | Boyut | gzip | Not |
| --- | --- | --- | --- |
| Arayüz – ana JavaScript parçası | 423,2 KB | 128,4 KB | React, arayüz kabuğu, çekirdek mantık, sözleşme şemaları, iki dil |
| Arayüz – tembel yüklenen pencereler (4 parça) | 11,0 KB | — | Ayarlar, Yardım, Modül Yöneticisi, Hakkında; ilk açılışta yüklenir |
| Arayüz – doğrulama worker'ı | 21,8 KB | 7,1 KB | Yalnızca doğrulama gerektiğinde başlar |
| Arayüz – stil | 33,1 KB | 6,5 KB | |
| Arayüz – yazı tipleri (4 dosya) | 184,5 KB | — | Inter ve JetBrains Mono (Latin + Latin Extended, değişken) |
| Arayüz toplamı (`dist/renderer`) | 674,1 KB | — | kaynak haritaları hariç |
| Ana süreç (`dist/main/main.cjs`) | 158,5 KB | 44,4 KB | |
| Preload (`dist/preload/preload.cjs`) | 4,3 KB | 1,3 KB | |
| `app.asar` (uygulamanın tamamı) | 841,8 KB | — | `node_modules` ve kaynak haritası içermez |
| `NOTREDA Labs.exe` (Electron çalışma zamanı) | 238,5 MB | — | |
| Paketlenmiş klasör (`release\win-unpacked`) | 358,0 MB | — | 79 dosya |
| Kurulum dosyası (NSIS, x64) | 116,0 MB | — | 121,671,812 bayt |

Uygulamanın kendi kodu paketin %1'inden azdır; boyutun neredeyse tamamı Electron/Chromium
çalışma zamanıdır. `three` paketi sürümü sabitlenmiş bir bağımlılıktır ama çekirdek tarafından
içe aktarılmadığı için pakete girmez; 3D motoru bağlandığında tembel yüklenen ayrı bir parça
olarak eklenecektir.

## Uygulanan önlemler

| Gereksinim | Uygulama |
| --- | --- |
| Gereksiz CPU/GPU kullanımından kaçınma | Sürekli çizim döngüsü yoktur. Referans ızgarası yalnızca görünüm, boyut, belge veya seçim değiştiğinde yeniden çizilir. Stil dosyalarında `@keyframes` canlandırması yoktur; yalnızca 90–120 ms'lik renk/kenarlık durum geçişleri vardır |
| Gereksiz arka plan süreçleri | Ek süreç yoktur. Chromium'un arka plan ağ etkinliği ve bileşen güncellemesi kapatılmıştır. Ölçüm yoklaması pencere gizliyken durur; otomatik kaydetme belge değişmemişse hiçbir şey yazmaz |
| Büyük modüller için tembel yükleme | Modül adaptörleri `import.meta.glob` ile ayrı parçalara bölünür ve ilk çizimden sonra yüklenir; pencereler `React.lazy` ile yüklenir |
| Pahalı hesapların arayüz iş parçacığı dışında yapılması | Proje doğrulaması web worker'da çalışır (30 s boşta kalınca sonlandırılır). Dosya okuma/yazma ve SHA-256 doğrulaması ana süreçte, eşzamansız yapılır |
| Verimli durum yönetimi, gereksiz React çizimlerinden kaçınma | Konu başına küçük depolar + seçici tabanlı `useSyncExternalStore`; bileşenler yalnızca seçtikleri dilim değişince çizilir. Değişmez belge + yapısal paylaşım sayesinde geri al/yinele adımı yalnızca değişen dalları tutar. Liste satırları `memo` ile sarılıdır |
| GPU hızlandırma desteği | Donanım hızlandırma ayarı (yeniden başlatma gerektirir). 3D motoruna kullanıcının seçtiği `powerPreference` ve sabit `maxPixelRatio: 2` iletilir |
| Kaynakların bırakılması | Modül görünümleri çalışma alanı değişince `dispose()` ile kapatılır; doğrulama worker'ı boşta kalınca sonlandırılır; zamanlayıcılar ve dinleyiciler bileşen kaldırılırken temizlenir |
| Duyarlı başlangıç | Pencere `ready-to-show` ile gösterilir (boş beyaz pencere yok); ilk yüklemede yalnızca kabuk vardır |

## Ölçülmeyenler

| Konu | Neden |
| --- | --- |
| Kare hızı (FPS), GPU belleği, çizim çağrıları | 3D motoru bu bilgisayarda yok. Çekirdek, motorun `getStats()` ile bildirdiği değerleri durum çubuğunda gösterecek biçimde hazırdır; değer uydurulmaz |
| Simülasyon süresi | Simülasyon modülü yok |
| Çok büyük projeler (binlerce bileşen) | Sistematik bir ölçüm yapılmadı. Birim testleri 400 adımlık rastgele bağla/ayır işlem dizisini ve dosya boyutu sınırını (64 MB) kapsar, ancak bunlar başarım ölçümü değildir. Kütüphane listesi aynı anda en çok 400 satır çizer; sanallaştırma yoktur |
| Soğuk başlangıç (yeniden başlatmadan sonraki ilk açılış) | Ölçümler dosyalar işletim sistemi önbelleğindeyken yapıldı |
| Kurulu ürünün başlangıcı | Kurulum dosyası çalıştırılmadı (sistemde değişiklik için onay gerekir) |
| Düşük donanımlı bilgisayarlar | Yalnızca bu bilgisayarda ölçüldü |
