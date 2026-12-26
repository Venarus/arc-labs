# Devir notları — geliştirmeye buradan başlayın

Bu belge, Arc Labs’ı devralan geliştirici içindir. Amacı ilk gün çalışan bir kurulum ve ilk değişiklik; ayrıntılar bağlantı
verilen belgelerdedir.

## 1. On dakikada kurulum

Gereken: Windows 10/11 (64 bit), [Node.js 22.18 ya da yenisi](https://nodejs.org), Git.

```powershell
git clone https://github.com/Venarus/arc-labs.git
cd arc-labs/ARC_LABS_FINAL
npm ci            # bağımlılıklar (birkaç dakika)
npm run build     # paketler, varlıklar, uygulama
npm start         # uygulama açılır
```

Geliştirirken `npm run dev` kullanın: arayüz değişiklikleri anında görünür. Komut satırı istemiyorsanız `scripts` klasöründeki
`baslat.cmd`, `gelistirme.cmd` ve `dogrula.cmd` çift tıklamayla çalışır. Üst klasördeki `ARC_LABS_PC01` … `PC05` projenin eski
parçalarıdır; yalnızca arşivdir, geliştirme `ARC_LABS_FINAL` içinde yapılır.

## 2. Uygulamayı tanımak

Karşılama ekranındaki **Akıllı İstasyon** örneğini açın → **Simülasyon** → **Çalıştır**. **Kontroller** sekmesinde sıcaklığı 30
derecenin üstüne kaydırın: OLED’deki sayı, LED halkası ve uyarı LED’i değişir. **Kod** sekmesindeki programı değiştirip **Yükle ve
çalıştır**’a basın. Bu tek örnek 3D motorundan simülasyona, kod yorumlayıcısından ekranlara kadar her katmandan geçer.

## 3. Kod nerede

| Ne değiştireceksiniz | Nerede |
| --- | --- |
| Pencere, menü, paneller, karşılama ekranı | `apps/desktop/src/renderer/shell` |
| Sade / Ayrıntılı görünüm: neyin nerede görüneceği | `useSimpleView()` kullanan bileşenler; başlangıç kartı ve sıradaki adım `shell/StartGuide.tsx`, kuralı `app/nextStep.ts`, sık kullanılan parçalar `app/quickParts.ts`, görünümü `styles/simple.css` |
| Renkler, boşluklar, yazı boyutları | `apps/desktop/src/styles/tokens.css` (bütün arayüz buradaki belirteçleri kullanır) |
| **Araçlar** (dersler, paylaşma, karta yükleme …) | Liste `apps/desktop/src/renderer/tools/registry.tsx`; kartlar yanındaki klasörlerde, hesapları `apps/desktop/src/integration` altında |
| Tarayıcı sürümü | `apps/desktop/src/web`, `vite.web.config.ts`, `npm run build:web` |
| Devre kütüphanesinin İngilizce metinleri | `education/translations/en.json` |
| Simülasyon çalışma alanı: kod editörü, kontroller, ekranlar, ölçü aletleri | `apps/desktop/src/integration/simulation/workbench` |
| Arayüz metinleri (Türkçe / İngilizce) | `packages/core/src/locales`, simülasyon için `workbench/strings.ts` |
| Devre çözücü ve parça modelleri | `packages/simulation/src` (`models/library` parçalar, `solver` çözücü) |
| Arduino programı: dil, kartlar, kitaplıklar | `packages/simulation/src/sketch` |
| 3D tezgâh, kablolar, kamera | `packages/engine3d/src` |
| Parça kütüphanesi ve parçaların modellere bağlanması | `packages/components/src` |
| Şematik ve PCB | `packages/pcb-schematic/src` |

Paketler birbirini doğrudan çağırmaz; aralarındaki her şey `apps/desktop/src/integration` içinden geçer. Devrenin tek sahibi
`packages/core`’dur: bir şeyi değiştirmek isteyen `session.dispatch(...)` ile komut gönderir.

Adım adım tarifler (model, parça, kart, Arduino kitaplığı, örnek proje, devre ekleme): [GELISTIRICI_KILAVUZU.md §6](GELISTIRICI_KILAVUZU.md#6-bileşen-eklemek-ve-bağlamak).

## 4. Değişiklikten sonra

```powershell
npm run typecheck                                          # ≈ 10 s
npx vitest run --root packages/simulation <dosya adı>      # yalnız ilgili testler
npm run test                                               # paket + modüller arası testler, ≈ 5 dk
npm run test:e2e                                           # gerçek uygulama, ≈ 15–20 dk (bilgisayarı kullanmaya devam edebilirsiniz)
```

- `packages/` altında bir şey değiştiyse uygulamada görmek için `npm run build:packages`, sonra `npm start`.
- Tek bir uçtan uca test dosyası: `node scripts/run-e2e.mjs --no-build 28-` (önce `npm run build:e2e -w @notreda/desktop`).
- Beklenen değerler veri sayfasından ya da el hesabından gelir; simülasyon çıktısından kopyalanmaz. Bir test düşerse önce
  hangisinin yanlış olduğunu bulun.
- Yeni bir sınır koyduysanız [KNOWN_LIMITATIONS.md](../KNOWN_LIMITATIONS.md)’ye, kullanıcının gördüğü bir değişiklikse
  [RELEASE_NOTES.md](../RELEASE_NOTES.md)’a yazın.

Bir pull request açıldığında derleme, tip denetimi ve testler GitHub’da kendiliğinden çalışır; **Actions › Doğrula › Run workflow**
ile elle de başlatılır (`.github/workflows/dogrula.yml`). Diğer iki iş akışı: **Tarayıcı sürümü** (`pages.yml`, sürüm numarası değişince
<https://venarus.github.io/arc-labs/> adresini günceller) ve **Kurulum denemesi** (`kurulum.yml`, yayımlanan kurulum programını temiz
Windows makinelerinde kurar ve kaldırır).

## 5. Yeni sürüm çıkarmak

1. Sürüm numarasını yükseltin: `npm version 0.16.0 --no-git-tag-version` ve
   `npm version 0.16.0 -w @notreda/desktop --no-git-tag-version`; ardından `npm run circuits` ve `npm run assets:sync`.
2. `npm run dist` → `release/` altında kurulum programı ve taşınabilir arşiv.
3. `npm run verify:release` → paketleri kurmadan doğrular.
4. GitHub’da bir Release açıp iki dosyayı ve `SHA256SUMS.txt`’yi ekleyin. **Kurulum denemesi** kendiliğinden çalışır; sonucuna bakın.

## 6. Sıradaki işler (önem sırasıyla)

1. **Lisans seçin.** Depoda lisans yok (`UNLICENSED`): herkese açık olsa bile başkaları kodu kullanamaz. Topluluk galerisine katkı ve
   ücretsiz kod imzası (SignPath Foundation) da OSI onaylı bir lisans ister. Üçüncü taraf lisansları `LICENSE_NOTICES.md` içindedir.
2. **Gerçek kartla deneyin.** Karta yükleme ve dijital ikiz yalnızca taklit bir kartla sınandı. Önemsiz bir Uno, bir ESP32 ve bir Pico ile
   *Araçlar › Karta yükle* ve *Dijital ikiz*i deneyin; protokoller `integration/board` altındadır.
3. **İki bilgisayarla birlikte çalışmayı deneyin** (*Araçlar › Birlikte çalış*): güvenlik duvarı sorusu ve kablosuz ağ gecikmesi yalnızca böyle görülür.
4. **Kod imzalama.** Adımlar ve ücretsiz seçenek: [IMZALAMA.md](IMZALAMA.md).
5. **Galeriyi doldurun ve gözetin.** Gönderiler `galeri-onerisi` etiketiyle gelir; devreyi açıp baktıktan sonra `galeri` etiketini vermek
   onu listeye alır, etiketi kaldırmak çıkarır.
6. **Kalan parça değerleri.** En çok kullanılanlar veri sayfasıyla karşılaştırıldı ([PARCA_DOGRULAMA.md](PARCA_DOGRULAMA.md)); genişleme
   paketinin geri kalanı doğrulanmamıştır. Aynı test dosyasına ölçüm ekleyerek sürdürün.
7. **Dil modeli ve fotoğraf** gerçek bir modelle ölçülmedi: birkaç gerçek breadboard fotoğrafıyla başarısını sayın.
8. **Pico için gerçek emülasyon:** `rp2040js` (MIT), Uno’daki `avr8js` gibi bağlanabilir.
9. **Denenmemiş ortamlar:** Windows 10, düşük donanım, %125–%200 ekran ölçeği, Firefox ve Safari.

## 7. Bilinmesi gerekenler

- Uygulama sade görünümle açılır, uçtan uca testler ise ayrıntılı görünümle (`launchApp`’in `view` seçeneği). Yeni bir denetim eklerken
  sade görünümde yeri olup olmadığına karar verin; oradakiler `29-simple-view.test.mjs` ile sınanır.
- `assets/`, `apps/desktop/assets/`, `COMPONENT_SUPPORT_MATRIX.json` ve raporlar **üretilir**; elle düzenlenmez.
- Bir model eklenince ya da çözücü değişince `packages/simulation/SIMULATION_MODEL_CATALOG.json` ve
  `packages/simulation/tests/examples` testlerinin karşılaştırdığı örnek çıktıları yenilenir
  (`node packages/simulation/scripts/run-examples.ts`; yalnızca `iterations` değişmelidir).
- Devre kütüphanesindeki 993 beklenen değer `npm run circuits:check` ile denetlenir; çözücüye dokunan her değişiklikten sonra
  çalıştırın.
