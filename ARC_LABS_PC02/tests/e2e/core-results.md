# Integration trial with the core: end-to-end results (generated file)

Run on 2026-12-02T13:19:37.658Z by `npm run test:e2e:core`. Do not edit: the runner overwrites this file.

The page under test runs the source code of @notreda/core 0.1.0 (folder `NOTREDA_LABS_PC01`, read-only) together with @notreda/engine3d 0.2.0. The user interface and the Electron shell of the core are not part of this trial.

- Result: **23 passed, 0 failed** of 23
- Duration: 12.7 s
- Electron 45.6.0, Chromium 156.0.8078.114, Windows_NT 10.0.19045 x64
- WebGL: WebGL 2.0 (OpenGL ES 3.0 Chromium)
- Content-Security-Policy of the core, sent as a response header: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: data:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
- Console errors and warnings of the page during the run: 0
- Screenshots: `docs/screenshots/cekirdek-01-devre-izometrik.png`, `docs/screenshots/cekirdek-02-simulasyon-verisi-gosterimi.png`, `docs/screenshots/cekirdek-03-duzenlenmis-devre.png`

| # | Test | Result | Time (ms) |
|---:|---|---|---:|
| 1 | Kayıt: çekirdeğin modül kayıt defteri 3D motorunu kabul eder ve etkinleştirir | passed | 2 |
| 2 | Görünüm: createViewport çekirdeğin kabında WebGL 2 ile çalışır, satır içi stil yok | passed | 4 |
| 3 | Kütüphaneden yerleştirme: breadboard tezgâha konur, ray köprüleri bağlantı olarak yazılır | passed | 129 |
| 4 | Yerleştirme: kart tezgâha, direnç ve LED breadboard deliklerine oturur | passed | 410 |
| 5 | Kablo aracı: iki bağlantı noktasına tıklayınca çekirdekte jumper bağlantısı oluşur | passed | 1091 |
| 6 | Taşıma: sürüklenen direnç yeni deliklere oturur, bağlantıları çekirdekte güncellenir | passed | 513 |
| 7 | Geri al / yinele: çekirdeğin geçmişi, araç çubuğundan ve 3D görünümde Ctrl+Z ile | passed | 45 |
| 8 | Gezinme araçları: Yörünge ve Kaydır sol tuşla kamerayı oynatır, projeye dokunmaz | passed | 922 |
| 9 | Görünümler: çekirdeğin yön düğmeleri; alttan görünüm isteği Türkçe açıklanır | passed | 1920 |
| 10 | Yakınlaştırma ve sığdırma | passed | 696 |
| 11 | Izgara: çekirdeğin ızgara düğmesi çizgileri gizler ve geri getirir | passed | 109 |
| 12 | Seçim: 3D görünüm ile çekirdeğin ortak seçimi iki yönde eşlenir | passed | 633 |
| 13 | Silme: 3D görünümde Delete tek geri alma adımıdır; çekirdek bağlantıları kaldırır | passed | 109 |
| 14 | Kablo düzenleme: renk, gevşeklik ve ucun başka bir bağlantı noktasına taşınması | passed | 322 |
| 15 | İstatistikler: çizim çağrıları ve üçgenler ölçülür; kare hızı yalnızca çizerken bildirilir | passed | 2221 |
| 16 | Simülasyon sonucu: motor verileni gösterir, başarısız sonucu göstermez | passed | 1014 |
| 17 | Gizle / göster: setActive(false) çizimi durdurur, proje izlenmeye devam eder | passed | 348 |
| 18 | Kaydet ve yeniden aç: çekirdeğin dosya biçiminden aynı sahne | passed | 333 |
| 19 | Çalışma alanı değişimi: dispose her şeyi bırakır, yeni görünüm sahneyi ve kamerayı geri getirir | passed | 510 |
| 20 | Dil: motor çekirdeğin arayüz dilini izler | passed | 48 |
| 21 | Doğrulama: çekirdeğin doğrulayıcısı düzenlenen projeyi hatasız ve uyarısız bulur | passed | 817 |
| 22 | Proje değişimi ve kapatma: yeni proje boş sahne; proje yokken yerleştirme reddedilir | passed | 104 |
| 23 | Sayfa temiz: konsol hatası, CSP ihlali, yakalanmamış hata veya hata tanılaması yok | passed | 0 |
