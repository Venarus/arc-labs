# LICENSE_NOTICES — Üçüncü Taraf Lisans Bildirimleri

> Bu dosya `npm run licenses` komutuyla **kurulu paketlerden otomatik üretilir**
> (`scripts/generate-license-notices.mjs`). Elle düzenlemeyin.
> Üretim: NOTREDA Labs 0.1.0, 329 kurulu paket incelendi.

## 1. NOTREDA Labs'ın kendi lisansı

`package.json` içinde `"license": "UNLICENSED"` ve `"private": true` olarak işaretlidir:
kaynak kod NOTREDA Labs'a aittir ve yayımlanmış bir açık kaynak lisansı yoktur.
Ürünün dağıtım lisansı proje sahibi tarafından belirlenecektir.

## 2. Uygulamayla birlikte dağıtılan bileşenler

Aşağıdaki liste, üretim derlemesinin kaynak haritalarından (hangi paketlerin
gerçekten pakete girdiği) ve stil dosyalarının başvurduğu yazı tiplerinden
türetilmiştir. Tam lisans metinleri `assets/licenses/THIRD_PARTY_NOTICES.txt`
dosyasındadır; bu dosya kurulum paketine eklenir ve uygulamada
**Yardım › Lisans Bildirimleri** altında gösterilir.

| Bileşen | Sürüm | Lisans | Kullanım |
| --- | --- | --- | --- |
| `@fontsource-variable/inter` | 5.3.0 | OFL-1.1 | Arayüz yazı tipi (yalnızca Latin ve Latin Extended alt kümeleri) |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | OFL-1.1 | Arayüz yazı tipi (yalnızca Latin ve Latin Extended alt kümeleri) |
| `lucide-react` | 1.86.0 | ISC | Arayüz paketine derlenir |
| `react` | 19.3.1 | MIT | Arayüz paketine derlenir |
| `react-dom` | 19.3.1 | MIT | Arayüz paketine derlenir |
| `scheduler` | 0.28.0 | MIT | Arayüz paketine derlenir |
| `electron` | 45.6.0 | MIT | Çalışma zamanı (Chromium ve Node.js içerir; kendi lisans dosyalarıyla birlikte dağıtılır) |

Lisans yükümlülükleri:

- **MIT / ISC**: telif hakkı ve izin bildirimi korunur (`THIRD_PARTY_NOTICES.txt`).
- **SIL Open Font License 1.1** (Inter, JetBrains Mono): yazı tipleri yazılımla birlikte
  dağıtılabilir; lisans metni ve telif bildirimi eklenmiştir, yazı tipleri tek başına satılmaz
  ve "Reserved Font Name" kuralları gereği değiştirilmeden kullanılır.
- **Electron / Chromium / Node.js**: electron-builder, `LICENSE.electron.txt` ve
  `LICENSES.chromium.html` dosyalarını paketlenmiş uygulamanın yanına kopyalar.

## 3. Bildirilen ancak bu derlemeye girmeyen bağımlılıklar

| Paket | Sürüm | Lisans | Not |
| --- | --- | --- | --- |
| `three` | 0.187.0 | MIT | Modüller için sabitlenen ortak sürüm; çekirdek kodu içe aktarmaz, bu yüzden pakete girmez |

## 4. Geliştirme araçları (dağıtılmaz)

| Paket | Sürüm | Lisans |
| --- | --- | --- |
| `@types/node` | 24.19.4 | MIT |
| `@types/react` | 19.3.3 | MIT |
| `@types/react-dom` | 19.3.0 | MIT |
| `@vitejs/plugin-react` | 6.3.0 | MIT |
| `ajv` | 8.20.0 | MIT |
| `electron` | 45.6.0 | MIT |
| `electron-builder` | 26.18.0 | MIT |
| `playwright-core` | 1.65.2 | Apache-2.0 |
| `typescript` | 7.0.2 | Apache-2.0 |
| `vite` | 8.4.1 | MIT |
| `vitest` | 5.1.2 | MIT |

## 5. Kurulu tüm paketlerin lisans dağılımı

Doğrudan ve dolaylı 329 paketin lisans tanımlayıcıları (`package-lock.json` ve paket bildirimleri):

| Lisans | Paket sayısı |
| --- | --- |
| MIT | 248 |
| ISC | 36 |
| Apache-2.0 | 11 |
| BSD-3-Clause | 10 |
| BlueOak-1.0.0 | 9 |
| BSD-2-Clause | 5 |
| MPL-2.0 | 2 |
| OFL-1.1 | 2 |
| (MIT OR CC0-1.0) | 1 |
| (WTFPL OR MIT) | 1 |
| 0BSD | 1 |
| Python-2.0 | 1 |
| WTFPL | 1 |
| WTFPL OR ISC | 1 |

İzin verici (MIT, ISC, Apache-2.0, BSD, 0BSD, BlueOak, OFL, CC0, Python-2.0, WTFPL) dışındaki tanımlayıcılar:

| Paket | Sürüm | Lisans | Durum |
| --- | --- | --- | --- |
| `lightningcss` | 1.33.0 | MPL-2.0 | Yalnızca derleme/test aracı; dağıtılmaz |
| `lightningcss-win32-x64-msvc` | 1.33.0 | MPL-2.0 | Yalnızca derleme/test aracı; dağıtılmaz |

Kurulu ağaçta GPL/AGPL lisanslı paket yoktur.

## 6. Özgün varlıklar

- Uygulama simgesi ve logo (`assets/icons`), kategori piktogramları (`src/renderer/ui/icons.tsx`)
  bu proje için özgün olarak üretilmiştir.
- Genel arayüz simgeleri `lucide-react` paketinden gelir (ISC).
- Örnek devreler (`assets/samples`) yalnızca veri içerir; üçüncü taraf model veya görsel içermez.
- Başka bir yazılımın arayüzü, kaynak kodu veya korunan varlığı kopyalanmamıştır.
