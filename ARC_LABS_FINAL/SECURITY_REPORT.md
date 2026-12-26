# SECURITY_REPORT — Güvenlik ve Gizlilik Raporu

Bu belgedeki her önlem kaynak kodda uygulanmıştır; “doğrulama” sütunu, onu sınayan otomatik
testi gösterir. Uçtan uca güvenlik testleri bütünleşik uygulamaya karşı çalışır
(`tests/e2e/product/05-security-layout.test.mjs`, 9 test) ve her tam test çalıştırmasında
yinelenir; birim testleri `apps/desktop/tests/unit/security.settings.test.ts` içindedir.

## 1. Electron sıkılaştırması

| Önlem | Uygulama | Doğrulama |
| --- | --- | --- |
| Bağlam yalıtımı | `contextIsolation: true` | e2e/05: pencerenin gerçek ayarları okunur |
| Arayüzde Node.js yok | `nodeIntegration: false`; iş parçacıklarında ve alt çerçevelerde de kapalı | e2e/05: `require`, `process`, `Buffer` tanımsız |
| Korumalı alan | `sandbox: true` + `app.enableSandbox()` | e2e/05 |
| Dar köprü | Önyükleme betiği yalnızca `window.notreda` nesnesini açar; `ipcRenderer` sızdırılmaz, köprü değiştirilemez | birim + e2e/05 |
| IPC gönderici denetimi | Her ileti için: pencerenin ana çerçevesi ve uygulama kökeni | birim |
| IPC yük doğrulaması | Her işleyici tür ve biçim denetler, `Result` döndürür | e2e/05: geçersiz istekler reddedilir |
| Yol yerine tutamaç | Arayüz dosya yolu veremez; yollar yerel aç/kaydet pencerelerinden gelir | e2e/05 |
| İçerik Güvenliği Politikası | Her yanıtta başlık olarak (aşağıda) | e2e/05: satır içi betik ve `eval` engellenir |
| Uygulama protokolü | `notreda://app/` yalnızca derleme klasörünü ve `module-assets` içindeki, izin verilen türdeki var olan dosyaları sunar | e2e/05: klasörden çıkma denemeleri 404/405/415 |
| Gezinme | `will-navigate` / `will-redirect` uygulama dışına izin vermez | e2e/05 |
| Yeni pencere / webview | `setWindowOpenHandler → deny`; `will-attach-webview` engelli | e2e/05 |
| İzinler | Bütün izin istekleri reddedilir; tek istisna, kullanıcının listeden kendi seçtiği seri porttur (gerçek karta yükleme) | e2e/05, e2e/40 |
| Ağ koruması | `webRequest.onBeforeRequest`: arayüzün uygulama dışına giden her isteği iptal edilir. Ağı kullanan dört iş (§4) yalnızca ana süreçteki kendi hizmetlerinden ve kullanıcının tıklamasıyla yapılır | e2e/05: `net.fetch` → `ERR_BLOCKED_BY_CLIENT` |
| Arka plan ağı | `disable-background-networking`, `disable-component-update`; yazım denetimi kapalı | kaynak |
| Uygulama menüsü | `Menu.setApplicationMenu(null)`: varsayılan kısayollarla yeniden yükleme / geliştirici araçları yok | e2e/05 |
| Geliştirici araçları | Paketlenmiş üründe kapalı | kaynak |
| Sigortalar (fuses) | `runAsNode`, `NODE_OPTIONS`, `--inspect` kapalı; yalnızca ASAR’dan yükleme; ASAR bütünlük doğrulaması | `apps/desktop/electron-builder.yml`; paketleme günlüğü; paketlenmiş uygulamaya hata ayıklayıcı bağlanamaz |
| Test anahtarları üründe yok | Test kancası, 3D ve şema yoklayıcıları, modülsüz başlatma anahtarı üretim derlemesinden derleme sırasında çıkarılır | e2e/05: üretim paketinde bu adlar aranır |

İçerik Güvenliği Politikası (üretim):

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: data:;
worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-src arcweb:;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

`arcweb:` benzetilen kartın kendi web sayfasıdır: korumalı bir çerçevede açılır, yanıtları simülasyondan gelir ve dışarıya istek
gönderemez (e2e/36). `'wasm-unsafe-eval'` yalnızca WebAssembly derlemesine izin verir; JavaScript `eval` yasaktır.
Geliştirme kipinde (Vite sunucusu) politika, anında yenileme için `'unsafe-inline'` ve yerel
WebSocket içerir; bu gevşetme üretim derlemesinde yoktur.

## 2. Modüllerin getirdiği yüzey

| Konu | Önlem | Doğrulama |
| --- | --- | --- |
| Modül kodu | Dört modül uygulamayla birlikte derlenir; çalışma zamanında dışarıdan kod yüklenmez. Modül çağrıları hataya karşı yalıtılır | kabuk/04: hata veren modül yalıtılır ve raporlanır |
| Modül çıktısı güvenilmez sayılır | Bileşen tanımları ve simülasyon sonuçları arayüze alınmadan önce sözleşme şemasına karşı doğrulanır | kabuk/04; `simulationController` |
| Varlıklar (GLB, PNG, WebP, JSON) | Yalnızca `module-assets` altından, göreli ve taşınabilir yollarla; uzantı beyaz listesi; GLB’ler yüklenirken tanımla karşılaştırılır (kimlik, birim, pin çapaları) | e2e/05 (protokol); paket/engine3d `pathSafety`; paket/components `assets`; int/expansion-3d (genişleme paketinin 1.690 modeli) |
| Genişleme paketleri (0.10.0) | Paketler geliştirme sırasında içe aktarılır ve uygulamayla birlikte dağıtılır; kurulu uygulama **çalışma zamanında paket yüklemez**. İçe aktarma betiği kaynak arşivi yalnızca okur, bildirim dosyasındaki her dosyanın SHA-256 özetini doğrular ve güvenli olmayan yol içeren arşivi reddeder. Derleme, şemadan geçmeyen tek bir tanımda durur. Çalışma zamanında dizin dosyasındaki her yol denetlenir (bir paket yalnızca kendi klasöründeki dosyaları adlandırabilir); tanımlar arayüze alınmadan önce sözleşme şemasına, lehim desenleri kaydedilmeden önce düzenleyicinin doğrulayıcısına karşı doğrulanır. Paket kod içermez: yalnızca JSON, GLB ve WebP | int/expansion-library (“refuses an index that names files outside the folder of its package”, “delivers only definitions the shared contract accepts”); int/expansion-eda (389 desen doğrulayıcıdan geçer); e2e/05 (protokol) |
| İş parçacıkları | Simülasyon, yönlendirme/DRC ve doğrulama iş parçacıkları aynı kökenden yüklenir; Node.js erişimleri yoktur | CSP `worker-src 'self'` |
| Mikrodenetleyici aygıt yazılımı | Yalnızca **veri** olarak (Intel HEX metni) kabul edilir, biçimi ve boyutu denetlenir (en çok 512 kB); emüle edilen işlemcide çalışır, ana bilgisayarda hiçbir şey çalıştırmaz | `tests/unit/simulation-settings` |
| SPICE metni | Uygulama SPICE dosyası **okumaz**: arayüzde SPICE içe aktarma yoktur. Dışa aktarma yalnızca metin yazar; yazma konumu yerel kaydet penceresinden gelir, metin ASCII’ye indirgenir. Motorun içe aktarıcısı (paket düzeyi) `.control`, `.shell`, `.include` gibi yönergeleri çalıştırmaz ve dosya okumaz | e2e/07; int/spice-export; paket/simulation |
| Kütüphanedeki 3D önizleme | Uygulamanın kendi GLB dosyasını `module-assets` protokolünden okur; modelde gömülü olmayan hiçbir kaynak istenmez (kütüphane modellerinde dış doku yoktur). Sürükle-bırak yalnızca uygulamanın kendi kütüphane satırından başlatılır; dışarıdan bırakılan dosya ya da metin bir bileşen yerleştirmez | e2e/06, e2e/10; e2e/05 (ağ isteği yok) |
| Üretim dışa aktarımı | Dosya adları temizlenir; yazma konumu yerel kaydet penceresinden gelir | e2e/07; paket/pcb-schematic |
| Devre Kütüphanesi (0.12.0) | Kütüphane uygulamayla birlikte gelir ve **salt okunurdur**; çalışma zamanında dışarıdan devre yüklenmez. Arayüz bir devreyi yol ile değil **kimlikle** ister; kimlik ana süreçte biçim ve uzunluk denetiminden geçer (`^[a-z0-9]+(-[a-z0-9]+)*$`, en çok 80 karakter), dizindeki dosya adı kütüphane klasörünün içinde çözülür (klasör dışına çıkan yol reddedilir), dosya boyutu sınırlıdır. Açılan devre kullanıcının açtığı her dosyayla aynı doğrulamadan geçer (şema, bütünlük); içeriği kod olarak çalıştırılmaz. Dizin, şemasına uymuyorsa boş kütüphane gösterilir | e2e/05 (köprüdeki `circuits` ad alanı; geçersiz kimlik reddedilir); e2e/21; int/circuit-library (her devre uygulamanın yükleyicisiyle açılır) |
| Çizim dışa aktarımı, SVG / PDF (geliştirme, 0.12.0 sonrası) | Çizimi şematik/PCB modülü arayüzde vektörel SVG olarak üretir. PDF için sayfalar ana sürece gönderilir ve orada **yeniden denetlenir**: en çok 64 sayfa, sayfa başına 32 MB, kâğıt 20–2000 mm; betik, `foreignObject`, gömülü resim, bağlantı, `style`, olay özniteliği, dış adres ya da `#` ile başlamayan `url(…)` başvurusu içeren sayfa temizlenmez, **reddedilir**. Sayfalar gizli bir pencerede yazdırılır: JavaScript kapalı, korumalı alan, kendine ait bellek içi oturum; pencere yalnızca bellekten sunulan tek belgeyi (`notreda-print://document/<rastgele>`) yükleyebilir, başka her istek iptal edilip günlüğe yazılır, bütün izinler reddedilir; belge kendi politikasını taşır (`default-src 'none'`). Diske yalnızca sonuç yazılır; yazma konumu yerel kaydet penceresinden gelir, arayüz yol veremez, önerilen dosya adı temizlenir. SVG dosyası var olan dışa aktarma kanalından yazılır | e2e/05 (köprüdeki `drawing` ad alanı; sekiz geçersiz çizim pencere açılmadan reddedilir); e2e/25 (dosyalar diskten okunur); `tests/unit/print-document` |
| Simülasyon geçmişi (geliştirme, 0.12.0 sonrası) | Biten analizlerin **özetleri** (dalga biçimleri değil) proje dosyasına değil kullanıcı profiline yazılır: `simulation-history/history-<proje kimliği>.json`. Arayüz yol veremez: proje kimliği ana süreçte kimlik deseniyle denetlenir (`/`, `\`, `:` içeremez, noktayla başlayamaz). Kayıt yazılırken ve okunurken alan alan yeniden kurulur (bilinmeyen alanlar atılır, eksik ya da yanlış türde kayıt reddedilir; proje başına en çok 50 çalışma, çalışma başına 96 seri), dosya 8 MB ile sınırlıdır, yazma atomiktir ve proje başına sıraya konur. Okunamayan dosya boş geçmiş sayılır | e2e/05 (köprüdeki `history` ad alanı; altı geçersiz istek reddedilir); e2e/26; int/simulation-history; paket/core `simulation.history` |

## 3. Proje verisi

- İçe alınan her belge şema ve bütünlük doğrulamasından geçer; proje içeriği hiçbir zaman kod
  olarak çalıştırılmaz. Doğrulama arayüzü kilitlemeden iş parçacığında yapılır.
- `__proto__` anahtarı ayrıştırma sırasında ve bellek içi belgelerde reddedilir (`FORBIDDEN_KEY`).
- Dosya boyutu 64 MB ile, iç içe derinlik ve dizi uzunlukları şemada sınırlıdır.
- Varlık yolları şema deseniyle sınırlanır (göreli; `..`, ters eğik çizgi, sürücü harfi, URL yok)
  ve ana süreçte ikinci kez denetlenir (ayrılmış Windows aygıt adları dahil).
- Modüle özel veri (`extensions`) okunurken yeniden doğrulanır: simülasyon ayarları ne içerirse
  içersin yalnızca geçerli ayarlara dönüşür; okunamayan şema/PCB belgesi ayrı tutulur ve proje
  yine de açılır (`tests/unit/simulation-settings`, `tests/integration/robustness`).
- Kaydetme atomiktir: geçici dosyaya yazılır, diske işlenir, yeniden adlandırılır; önceki sürüm
  `.bak` olarak korunur. Kaydetme başarısız olursa var olan dosya değişmez (kabuk/02).

## 4. Gizlilik

- Telemetri, kullanım analizi, çökme raporu gönderimi, reklam ya da otomatik güncelleme yoktur.
- **Uygulama kendiliğinden hiçbir ağ bağlantısı kurmaz.** Yazı tipleri ve bütün varlıklar pakettedir. Kullanıcı istediğinde ağı
  kullanan işler (0.15.0) ve gönderilen veri:

  | İş | Nereye | Ne gider |
  | --- | --- | --- |
  | Topluluk galerisini getirmek | `api.github.com` | Yalnızca liste isteği. Devre göndermek tarayıcıda GitHub’ın formunu açar; gönderen kullanıcıdır |
  | Dil modeli (kapalı gelir) | Kullanıcının seçtiği adres: kendi bilgisayarı, Anthropic, OpenAI ya da uyumlu bir hizmet | Yazılan istek, seçilen kod ya da fotoğraf ve kütüphane özeti. Anahtar işletim sisteminin korumasıyla şifreli saklanır, arayüze geri verilmez |
  | Arduino kitaplığı / kart paketi kurmak | Kurulu `arduino-cli`’nin kaynakları | İndirme, kullanıcı onaylayınca Arduino’nun kendi aracıyla yapılır |
  | Birlikte çalışmak | Yalnızca yerel ağdaki bilgisayar (TCP 47610) | Proje; oturum kodundan türetilen anahtarla şifreli (scrypt, AES-256-GCM) |

  Mağaza aramaları ve GitHub sayfaları uygulamada değil, kullanıcının tarayıcısında açılır.
- **Paylaşım bağlantısı devrenin ve programın tamamını taşır.** İçerik adresin `#` sonrasındadır; tarayıcı bu bölümü sunucuya
  göndermez. Bağlantıyı alan herkes içeriği görür. Alınan bağlantı, açılan her dosyayla aynı doğrulamadan geçer.
- **Tarayıcı sürümü** GitHub Pages’te durur; sayfayı açan kişinin IP adresini GitHub görür. Projeler tarayıcıda kalır.
- Günlükler yereldir (`%APPDATA%\Arc Labs\logs`); ev dizini `~` olarak maskelenir. Günlükte
  uygulama ve modül sürümleri, açılan dosyanın adı ve boyutu, 3D görünümü çizen grafik
  bağdaştırıcının adı bulunur; proje içeriği yazılmaz.
- Proje dosyalarına kullanıcı adı, makine adı ya da mutlak yol yazılmaz.
- Uygulama yalnızca kendi veri klasörüne ve kullanıcının seçtiği dosyalara yazar. Veri klasörü
  yönlendirildiğinde (`NOTREDA_USER_DATA_DIR`: testler, taşınabilir kullanım) standart profil
  klasörü oluşturulmaz (e2e/05; `verify:package`).
- Depoda ve pakette kimlik bilgisi, API anahtarı ya da belirteç yoktur.

## 5. Bağımlılıklar ve lisanslar

Dağıtılan üçüncü taraf kodu ve lisans yükümlülükleri `LICENSE_NOTICES.md` dosyasındadır; bildirim
gerçek paket içeriğinden üretilir. Kurulu 394 paket arasında GPL/LGPL/AGPL lisanslı paket yoktur.
Bağımlılık sürümleri kilit dosyasıyla sabitlenmiştir; 0.12.0 hiçbir bağımlılık eklememiş ya da
sürümünü değiştirmemiştir. Bilinen güvenlik açıkları için çevrimiçi tarama (`npm audit`) son kez
12 Aralık 2026’da çalıştırılmıştır: 12 bulgu (11 orta, 1 yüksek), hepsi paketleme aracı
`electron-builder`’ın geçişli bağımlılıklarındadır ve **dağıtılan uygulamaya girmez**
(`KNOWN_LIMITATIONS.md` §8).

## 6. Bilinen sınırlar

- **Kod imzası yok.** Kurulum dosyası ve yürütülebilir dosya imzalanmamıştır (yetkili sertifika
  yoktur); Windows SmartScreen uyarı gösterebilir. İmzalama adımları: `docs/IMZALAMA.md`. Dağıtılan dosyaların SHA-256 özetleri
  `release/SHA256SUMS.txt` dosyasındadır.
- **Modüller arayüz süreci içinde çalışır.** Hataları yalıtılır, ancak kötü niyetli bir modüle
  karşı süreç düzeyinde korumalı alan yoktur; modüller güvenilen ürün bileşenleridir.
- **Simülasyon ve kural denetimleri güvenlik garantisi değildir.** Hesaplanan değerler ve ERC/DRC
  sonuçları fiziksel bir devrenin elektriksel güvenliğini ya da bir kartın üretilebilirliğini
  garanti etmez; uygulama bunu ilgili ekranlarda belirtir.
- Bağımsız bir güvenlik denetimi ya da sızma testi yapılmamıştır.
