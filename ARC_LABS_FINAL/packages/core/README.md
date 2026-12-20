# NOTREDA Labs — Çekirdek Uygulama (`@notreda/core`, PC 1/5)

NOTREDA Labs; çevrimdışı çalışan, gerçekçi 3D devre kurulumu, şematik, simülasyon ve PCB
tasarımını tek bir masaüstü uygulamasında birleştirmeyi hedefleyen bir elektronik
mühendisliği ürünüdür. Bu klasör beş modülden **birincisini** içerir:

| Bu modülün sorumluluğu | Bu modülün sorumluluğu **olmayan** |
| --- | --- |
| Electron masaüstü uygulaması ve Türkçe arayüz | 3D motoru (`@notreda/engine3d`, PC 2) |
| Proje/dosya yönetimi, otomatik kurtarma, geri al/yinele | Bileşen kütüphanesi ve GLB modelleri (`@notreda/components`, PC 3) |
| Paylaşılan veri sözleşmesi (TypeScript + JSON Schema) | Devre simülasyonu (`@notreda/simulation`, PC 4) |
| Tek yetkili elektriksel bağlantı modeli | Şematik/PCB düzenleyicileri (`@notreda/pcb-schematic`, PC 5) |
| Modül kayıt, yetenek algılama, yaşam döngüsü, hata yalıtımı | |
| Ayarlar, yerelleştirme, günlükleme, güvenlik, paketleme | |

Diğer dört modül bu bilgisayarda yoktur. Uygulama onlar olmadan derlenir ve çalışır; eksik
modüle bağlı her işlev arayüzde açıkça **"kullanılamıyor"** olarak gösterilir. Sahte modül,
sahte bileşen veya uydurma ölçüm değeri içermez.

![Çalışma alanı](../../docs/screenshots/kabuk/10-ornek-devre-bilesen-ozellikleri.png)

## Hızlı başlangıç

Gereksinim: Windows 10/11 x64 ve Node.js ≥ 22.12 (geliştirme sırasında 24.23.0 kullanıldı).

Bu bilgisayarda sistem genelinde Node.js kurulu değildi; kurulum yapılmadan resmi
taşınabilir paket `.tools\node` klasörüne çıkarıldı (SHA-256 doğrulandı). `scripts\*.cmd`
dosyaları önce sistemdeki Node.js'i, yoksa bu taşınabilir kopyayı kullanır.

| Ne yapmak istiyorsunuz? | Çift tıklayın / çalıştırın |
| --- | --- |
| Uygulamayı başlatmak | `scripts\baslat.cmd` |
| Canlı önizleme (kod değişince arayüz anında güncellenir) | `scripts\gelistirme.cmd` |
| Tüm denetim ve testleri çalıştırmak | `scripts\dogrula.cmd` |
| Paketlenmiş uygulamayı açmak (oluşturulduysa) | `release\win-unpacked\NOTREDA Labs.exe` |

Sistemde Node.js varsa doğrudan npm komutları da kullanılabilir:

```bat
npm install            :: bağımlılıkları kurar (package-lock.json ile birebir)
npm run dev            :: geliştirme modu (Vite HMR + Electron)
npm run build          :: üretim derlemesi -> dist/
npm start              :: dist/ içindeki uygulamayı başlatır
npm run typecheck      :: TypeScript (strict) denetimi: ana süreç, arayüz, testler
npm test               :: birim/bütünleşim testleri (Vitest)
npm run test:e2e       :: gerçek Electron uygulaması üzerinde uçtan uca testler
npm run verify         :: typecheck + sözleşme denetimi + tüm testler
npm run contracts:generate   :: contracts/ altındaki JSON şemalarını yeniden üretir
npm run licenses       :: LICENSE_NOTICES.md ve THIRD_PARTY_NOTICES.txt üretir
npm run pack           :: release/win-unpacked (paketlenmiş uygulama)
npm run dist           :: release/NOTREDA-Labs-Setup-<sürüm>-x64.exe (NSIS kurulum)
```

> **Ağ notu:** Bu bilgisayarda HTTPS trafiği yerel bir güvenlik yazılımı tarafından
> denetleniyor; Node.js'in kendi sertifika deposu bu kökü tanımadığı için Electron
> ikilisinin indirilmesi `SELF_SIGNED_CERT_IN_CHAIN` hatası verdi. Çözüm, TLS doğrulamasını
> kapatmak **değil**, Windows sertifika deposunu kullanmaktır:
> `set NODE_OPTIONS=--use-system-ca` ve ardından `npm install`.
> Uygulamanın kendisi çalışırken hiçbir ağ bağlantısı kurmaz.

> **Paketleme notu:** `npm run pack` / `npm run dist` öncesinde `release\win-unpacked` içinden
> çalışan uygulamayı kapatın. Klasör kullanımdaysa paketleme hiçbir şeyi silmeden durur ve nedenini
> söyler (`scripts/check-release-unlocked.mjs`). İlk `npm run dist`, NSIS araçlarını
> electron-builder önbelleğine indirir; sonraki paketlemeler ağ gerektirmez.

## Klasör yapısı

```
ARC_LABS_PC01/
├─ src/
│  ├─ main/          Electron ana süreci: pencere, güvenlik, protokol, IPC, dosya servisleri
│  ├─ preload/       contextBridge ile açılan dar, tipli köprü (window.notreda)
│  ├─ renderer/      React arayüzü (kabuk, paneller, pencereler, web worker)
│  ├─ core/          Çerçeveden bağımsız alan mantığı: doğrulama, bağlantı modeli,
│  │                 komutlar, geri al/yinele, serileştirme, içe/dışa aktarma, SI birimleri
│  ├─ shared/        Veri sözleşmesi (tipler + şemalar), IPC tipleri, ayarlar, hata kodları
│  ├─ integration/   Modül arayüzleri, yetenekler, kayıt defteri, adaptör keşfi
│  ├─ locales/       Türkçe (varsayılan) ve İngilizce metinler
│  ├─ styles/        Tasarım belirteçleri ve stil dosyaları
│  └─ index.ts       @notreda/core genel giriş noktası
├─ assets/           Simge, örnek devreler (yalnızca veri), lisans bildirimleri
├─ contracts/        Makinece okunur sözleşme: JSON Schema, TypeScript kopyaları, örnekler
├─ module-assets/    Modül varlıkları için kök (entegrasyonda doldurulur)
├─ tests/            unit/ (Vitest) · e2e/ (playwright-core + Electron) · results/
├─ docs/             Güvenlik ve performans notları, ekran görüntüleri
├─ scripts/          Derleme, geliştirme, sözleşme ve lisans betikleri
└─ *.md              README, ARCHITECTURE, SHARED_CONTRACT, INTEGRATION_GUIDE,
                     LICENSE_NOTICES, TEST_REPORT, COMPLETION_REPORT
```

`node_modules/`, `dist/`, `dist-e2e/`, `release/`, `.tools/` ve `.userdata/` üretilen veya
indirilen içeriktir; kaynak teslimatının parçası değildir (`.gitignore`).

## Uygulama verileri

| Durum | Konum |
| --- | --- |
| Geliştirme ve `npm start` | `<proje>\.userdata\dev` (gerçek kullanıcı profiline dokunmaz) |
| Kurulu ürün | `%APPDATA%\NOTREDA Labs` |
| Taşınabilir kullanım / testler | `NOTREDA_USER_DATA_DIR` ortam değişkeniyle verilen klasör |

İçerik: `settings.json`, `recent-projects.json`, `recovery\` (kurtarma kopyaları), `logs\`
ve Chromium oturum verileri (`session\`). Hiçbiri bilgisayardan dışarı gönderilmez.

## Belgeler

| Belge | İçerik |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Süreç modeli, katmanlar, durum yönetimi, tasarım kararları |
| [SHARED_CONTRACT.md](SHARED_CONTRACT.md) | Beş modülün paylaştığı veri sözleşmesi |
| [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md) | PC 2–5 modüllerinin bağlanması, beklenen dışa aktarımlar |
| [LICENSE_NOTICES.md](LICENSE_NOTICES.md) | Bağımlılık sürümleri ve lisansları (otomatik üretilir) |
| [TEST_REPORT.md](TEST_REPORT.md) | Çalıştırılan testler ve gerçek sonuçları |
| [COMPLETION_REPORT.md](COMPLETION_REPORT.md) | Tamamlanan/eksik işler, sınırlamalar, teslim durumu |
| [docs/SECURITY.md](docs/SECURITY.md) | Electron güvenlik yapılandırması ve doğrulaması |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | Ölçülen başlangıç süresi, bellek ve paket boyutları |
