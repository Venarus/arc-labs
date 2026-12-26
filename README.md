# Arc Labs

Çevrimdışı çalışan, Türkçe ve İngilizce arayüzlü elektronik laboratuvarı (Windows): 3D breadboard’da devre kurma, gerçek devre
simülasyonu, Arduino ve MicroPython programı yazma, dersler, şematik, PCB ve üretim dosyaları.

![Sade görünüm: boş tezgâhta üç başlangıç ve sık kullanılan parçalar](ARC_LABS_FINAL/docs/screenshots/urun-80-sade-bos-tezgah.png)

![Bir devre çalışırken: kod, seri port ve canlı gösterge](ARC_LABS_FINAL/docs/screenshots/urun-83-sade-simulasyon.png)

| Ne arıyorsunuz | Nerede |
| --- | --- |
| **Kurmadan denemek** (tarayıcıda) | <https://venarus.github.io/arc-labs/> |
| Hazır program (kurulum ya da taşınabilir) | [Releases](https://github.com/Venarus/arc-labs/releases) |
| Uygulamanın tanıtımı ve kaynaktan derleme | [ARC_LABS_FINAL/README.md](ARC_LABS_FINAL/README.md) |
| **Geliştirmeyi devralmak** | [ARC_LABS_FINAL/docs/DEVIR_NOTLARI.md](ARC_LABS_FINAL/docs/DEVIR_NOTLARI.md) |
| Kullanım kılavuzu | [ARC_LABS_FINAL/docs/KULLANIM_KILAVUZU.md](ARC_LABS_FINAL/docs/KULLANIM_KILAVUZU.md) |
| Bilinen sınırlar | [ARC_LABS_FINAL/KNOWN_LIMITATIONS.md](ARC_LABS_FINAL/KNOWN_LIMITATIONS.md) |

```powershell
git clone https://github.com/Venarus/arc-labs.git
cd arc-labs/ARC_LABS_FINAL
npm ci
npm run build
npm start
```

Gereken: Windows 10/11 (64 bit) ve Node.js 22.18 ya da yenisi.

`ARC_LABS_FINAL` geliştirilen üründür. `ARC_LABS_PC01` … `ARC_LABS_PC05` projenin birleştirilmeden önceki beş parçasıdır; arşiv
olarak durur. Proje için henüz bir lisans seçilmemiştir.
