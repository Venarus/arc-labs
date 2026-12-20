# Güvenlik yapılandırması

Aşağıdaki her madde kaynakta uygulanmış ve belirtilen testle doğrulanmıştır
(`tests/unit/security.settings.test.ts`, `tests/e2e/05-security-layout.test.mjs`).

## Electron sıkılaştırması

| Önlem | Uygulama | Doğrulama |
| --- | --- | --- |
| Context isolation | `contextIsolation: true` | E2E: `getLastWebPreferences()` |
| Node.js erişimi yok | `nodeIntegration: false`, worker ve alt çerçevelerde de kapalı | E2E: `require`, `process`, `Buffer` tanımsız |
| Korumalı alan | `sandbox: true` + `app.enableSandbox()` | E2E |
| Dar köprü | Preload yalnızca `window.notreda` nesnesini açar; `ipcRenderer` sızdırılmaz | Birim (kaynak denetimi) + E2E (köprü değiştirilemez) |
| IPC gönderici denetimi | Her ileti: pencerenin ana çerçevesi + uygulama kökeni (`isTrustedSender`) | Birim |
| IPC yük doğrulaması | Her işleyici türleri/biçimleri denetler, `Result` döndürür | E2E: 13 geçersiz istek reddedildi |
| Yol yok, tutamaç var | Arayüz yazma yolu veremez; yollar yerel pencerelerden gelir | E2E: yol tutamaç olarak reddedildi |
| CSP | `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; …` her yanıtta başlık olarak | E2E: satır içi betik ve `eval` engellendi |
| Uygulama protokolü | `notreda://app/` yalnızca derleme klasörü ve `module-assets` içindeki var olan dosyaları sunar | E2E: 9 kaçış denemesi 404/405 |
| Gezinme | `will-navigate`/`will-redirect` uygulama dışına izin vermez | E2E |
| Yeni pencere / webview | `setWindowOpenHandler → deny`, `will-attach-webview` engelli | E2E |
| İzinler | Tüm izin istekleri reddedilir | E2E |
| Ağ koruması | `webRequest.onBeforeRequest`: uygulama dışı her istek iptal edilir (ana süreç kaynaklı olanlar dahil) | E2E: `net.fetch` → `ERR_BLOCKED_BY_CLIENT` |
| Arka plan ağı | `disable-background-networking`, `disable-component-update`, yazım denetimi kapalı | Kaynak |
| Uygulama menüsü | `Menu.setApplicationMenu(null)` (varsayılan kısayollarla yeniden yükleme/DevTools yok) | E2E |
| DevTools | Paketlenmiş üründe kapalı (`devTools: false`) | Kaynak |
| Sigortalar (fuses) | `runAsNode`, `NODE_OPTIONS`, `--inspect` kapalı; yalnızca ASAR; bütünlük doğrulaması | `electron-builder.yml`, paketleme günlüğü |

`'wasm-unsafe-eval'` yalnızca WebAssembly derlemesine izin verir (JavaScript `eval` hâlâ
yasaktır); 3D varlık çözücüleri ve simülasyon motoru için öngörülmüştür.

## Proje verisi

- İçe alınan her belge şema + bütünlük doğrulamasından geçer; proje içeriği hiçbir zaman
  kod olarak çalıştırılmaz.
- `__proto__` anahtarı ayrıştırma sırasında ve bellek içi belgelerde reddedilir.
- Dosya boyutu 64 MB, iç içe derinlik ve dizi uzunlukları şemada sınırlıdır.
- Varlık yolları şema deseniyle sınırlanır (göreli, `..` yok, sürücü/URL yok) ve
  `resolveInside` ile ikinci kez denetlenir (ayrılmış Windows aygıt adları dahil).

## Gizlilik

- Telemetri, çökme raporu gönderimi, otomatik güncelleme veya analiz kodu yoktur.
- Uygulama çalışırken hiçbir ağ bağlantısı kurmaz; kurulamaz da (yukarıdaki ağ koruması).
- Günlüklerde ev dizini `~` ile maskelenir; günlükler bilgisayardan çıkmaz.
- Proje dosyalarına kullanıcı adı, makine adı veya mutlak yol yazılmaz.
- Uygulama yalnızca kendi veri klasörüne yazar. Veri klasörü yönlendirildiğinde (geliştirme,
  testler, `NOTREDA_USER_DATA_DIR`) standart profil klasörü (`%APPDATA%\NOTREDA Labs`) oluşturulmaz;
  bu, birim testleriyle ve uçtan uca bir denetimle korunur.

## Bilinen sınırlar

- Kurulum dosyası ve yürütülebilir dosya **imzalanmamıştır** (kod imzalama sertifikası yok);
  Windows SmartScreen uyarı gösterebilir.
- Modüller arayüz süreci içinde çalışır. Hatalar yalıtılır, ancak kötü niyetli bir modül için
  süreç düzeyinde korumalı alan yoktur; modüller güvenilen proje bileşenleridir.
- Geliştirme modunda (Vite sunucusu) CSP, HMR için `'unsafe-inline'` ve yerel WebSocket içerir;
  bu gevşetme üretim derlemesinde yoktur.
