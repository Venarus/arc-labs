# End-to-end test results (generated file)

Run on 2026-12-02T13:19:12.615Z by `npm run test:e2e`. Do not edit: the runner overwrites this file.

- Result: **28 passed, 0 failed** of 28
- Duration: 29.0 s
- Electron 45.6.0, Chromium 156.0.8078.114, Windows_NT 10.0.19045 x64
- WebGL: WebGL 2.0 (OpenGL ES 3.0 Chromium) - ANGLE (Intel, Intel(R) UHD Graphics 730 (0x00004692) Direct3D11 vs_5_0 ps_5_0, D3D11)
- Keyboard input: 32 keys injected natively, 0 delivered as DOM events (mode: native)
- Console errors and warnings of the page during the run: 0

| # | Test | Result | Time (ms) |
|---:|---|---|---:|
| 1 | Açılış: motor başlatma, WebGL 2 ve Türkçe arayüz | passed | 3 |
| 2 | Varlık yükleme ve ilk görüntü | passed | 119 |
| 3 | Kamera: sağ tuşla döndürme ve açı sınırları | passed | 704 |
| 4 | Kamera: orta tuş ve Shift + sağ tuşla kaydırma | passed | 492 |
| 5 | Kamera: tekerlekle yakınlaştırma ve mesafe sınırları | passed | 226 |
| 6 | Kamera: görünüm düğmeleri, izdüşüm, sıfırlama, sığdırma ve klavye kısayolları | passed | 4346 |
| 7 | Kamera: hareket hassasiyeti ayarı | passed | 881 |
| 8 | Seçim: tıklama, Ctrl ile çoklu seçim, alan seçimi, Esc ve Seçilene Odaklan | passed | 1440 |
| 9 | Yerleştirme: paletten seçip breadboard deliklerine oturtma (perspektif görünüm) | passed | 233 |
| 10 | Yerleştirme: çakışma reddedilir, Türkçe uyarı gösterilir | passed | 234 |
| 11 | Yerleştirme: İptal düğmesi, Esc ve sağ tık ile vazgeçme | passed | 628 |
| 12 | Yerleştirme: paletten sürükle-bırak (DOM sürükleme olayları) | passed | 119 |
| 13 | Taşıma: oturtulmuş direnç başka deliklere, kablolu kart tezgâh üzerinde | passed | 1046 |
| 14 | Döndürme: R tuşu, kablolar ve oturtulmuş parçalar birlikte döner | passed | 930 |
| 15 | Çoğaltma, silme, geri alma ve yineleme | passed | 1118 |
| 16 | Kablo: bağlama, yönlendirme noktası, iptal yolları ve geçersiz bağlantı | passed | 1413 |
| 17 | Kablo düzenleme: renk, eğrilik, yönlendirme noktaları, uç ayırma, yeniden bağlama, silme | passed | 1479 |
| 18 | Breadboard: bölünebilir güç hattı köprüsü ağları değiştirir | passed | 641 |
| 19 | Birden çok breadboard: yerleştirme, kartlar arası kablo, taşıma ve döndürmede tutarlılık | passed | 1325 |
| 20 | Kaydetme ve geri yükleme: proje dosyası birebir geri gelir, geçersiz dosya reddedilir | passed | 1178 |
| 21 | Grafik kalitesi: Düşük / Orta / Yüksek, proje ve yakalama davranışı değişmez | passed | 1135 |
| 22 | Dil: İngilizceye geçiş ve Türkçeye dönüş | passed | 147 |
| 23 | Simülasyon: modül yokken "bağlı değil"; dış durum uygulanınca LED görseli değişir | passed | 945 |
| 24 | GPU kaynakları: sahne değişimlerinde sızıntı yok, kapatınca her şey serbest | passed | 374 |
| 25 | WebGL bağlamı kaybolup geri gelince sahne aynı şekilde çizilir | passed | 1743 |
| 26 | Motor, görünüm takılıyken doğrudan kapatılır (dispose) | passed | 524 |
| 27 | Durum çubuğu: çizim sürerken kare hızı, görüntü değişmeyince "Boşta" | passed | 4698 |
| 28 | Sayfa konsolu: hata, uyarı veya CSP ihlali yok | passed | 0 |
