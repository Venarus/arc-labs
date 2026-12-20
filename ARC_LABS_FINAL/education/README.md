# Arc Labs eğitim devre kütüphanesi

Bu klasör, uygulamanın **Devre Kütüphanesi**'ni (karşılama ekranı ve *Dosya → Devre Kütüphanesi…*) üretir.
Kütüphanedeki her devre bir *tariften* kurulur, breadboard üzerine yerleştirilir, benzetimi yapılır ve
el hesabıyla karşılaştırılır. Benzetimi el hesabıyla örtüşmeyen devre kütüphaneye yazılmaz.

Güncel içerik: **226 devre, 14 konu başlığı, 993 denetlenen değer** (sürüm 0.12.0).

| Konu | Devre | Düzey 1 | Düzey 2 | Düzey 3 |
| --- | ---: | ---: | ---: | ---: |
| Temel DC Devreleri | 21 | 10 | 6 | 5 |
| Ölçme ve Laboratuvar Aletleri | 13 | 5 | 7 | 1 |
| LED, Buton ve Anahtarlar | 16 | 11 | 5 | 0 |
| Kondansatör, Bobin ve Zaman Sabitleri | 10 | 0 | 5 | 5 |
| AC Devreler ve Süzgeçler | 14 | 0 | 6 | 8 |
| Diyot Uygulamaları | 19 | 2 | 11 | 6 |
| Transistörlü Devreler | 24 | 0 | 7 | 17 |
| İşlemsel Yükselteçler | 18 | 0 | 4 | 14 |
| 555 Zamanlayıcı ve Osilatörler | 9 | 0 | 5 | 4 |
| Güç Kaynakları ve Regülasyon | 10 | 0 | 3 | 7 |
| Sayısal Elektronik | 25 | 6 | 9 | 10 |
| Sensör Devreleri | 13 | 2 | 7 | 4 |
| Motor, Röle ve Güç Elemanları | 20 | 3 | 7 | 10 |
| Arduino Uygulamaları | 14 | 3 | 8 | 3 |
| **Toplam** | **226** | **42** | **90** | **94** |

Devrelerin açıldığı analiz: etkileşimli benzetim 107, zaman analizi 64, DC çalışma noktası 33, AC taraması 18,
DC taraması 4.

## Klasör yapısı

```
education/
  src/builder/     tarifi projeye çeviren kurucu
    types.ts         tarifin biçimi (CircuitRecipe, Check, AnalysisChoice …)
    breadboard.ts    breadboard'un delikleri ve şeritleri
    layout.ts        parçaların karta oturtulması, atlama tellerinin seçilmesi
    project.ts       uygulamanın kendi komutlarıyla projenin kurulması; ağların tarifle karşılaştırılması
    checks.ts        benzetim ve beklenen değerlerin denetimi
    library.ts       kütüphane dosyalarının yazılması (kararlı kimlikler, tanımlar tek dosyada)
  src/catalog/     tarifler, konu başına bir dosya (temel-dc.ts, diyot.ts, opamp.ts …)
    parts.ts         tariflerin kullandığı parça kısaltmaları (r(), led(), npn() …)
    helpers.ts       denetim kısaltmaları (volt(), amp(), reports(), timeTo() …) ve ortak el hesabı işlevleri
  src/generate.ts  kütüphaneyi kurar (npm run circuits)
  src/probe.ts     tek devrenin benzetim sonucunu döker (geliştirme aracı)
  src/survey.ts    her devreyi şematik ve PCB çalışma alanlarından geçirir (geliştirme aracı)
  library/         ÜRETİLEN dosyalar: index.json, definitions.json, projects/<kimlik>.json
```

`library/` elle düzenlenmez. Uygulama, bu klasörün `apps/desktop/assets/circuits` altındaki kopyasını okur
(`npm run assets:sync`); kurulu uygulamada `resources/circuits`.

## Komutlar (ARC_LABS_FINAL kökünde)

| Komut | İş |
| --- | --- |
| `npm run circuits` | Bütün devreleri kurar, doğrular ve `education/library/` altına yazar (≈ 45 s). |
| `npm run circuits:check` | Yazmaz; depodaki dosyalar tariflerin ürettiğinden farklıysa hata verir. |
| `node scripts/run-ts-module.mjs education/src/generate.ts <kimlik> … [--verbose]` | Yalnız adı verilen devreleri kurar ve doğrular (yazmaz). `category:<konu>` bir konunun tüm devrelerini seçer. |
| `node scripts/run-ts-module.mjs education/src/probe.ts <kimlik> [--set R1.resistance=2200] [--at 0.01,0.02]` | Devrenin düğüm gerilimlerini, akımlarını ve bileşen durumlarını döker. |
| `node scripts/run-ts-module.mjs education/src/survey.ts [--detail] [--fit-before \| --fit-after] [--out dosya.json] [kimlik …]` | Devreyi uygulamanın yükleyicisiyle açar, şemasını çizdirir, kartını otomatik adımlarla yapar (`--fit-before`: kart yönlendirmeden önce parçalara sığdırılır). `--out` her devre için kart boyutunu, yönlendirme sonucunu, via sayısını ve katman başına yol uzunluğunu yazar. |
| `npm run assets:sync` | Kütüphaneyi uygulamanın kaynak klasörüne kopyalar. |

Motor, bileşen bağlamaları ya da bileşen tanımları değiştiğinde önce `npm run build:packages`, sonra
`npm run circuits` ve `npm run assets:sync` çalıştırılır. Kök test
`tests/integration/circuit-library.test.ts` (`npm run test:integration`) kütüphanenin tümünü yeniden kurar,
depodaki dosyalarla bayt bayt karşılaştırır ve her devreyi şematik → PCB yolundan geçirir; kütüphane eskidiyse
ya da bir devre artık doğrulanmıyorsa test kırmızıdır.

## Bir devre nasıl doğrulanır

1. **Kurulum.** Tarifteki parçalar bileşen kütüphanesinden alınır; breadboard'a uyanlar karta oturtulur,
   ötekiler (pil, ölçü aleti, motor, Arduino) tezgâha konur. Bağlantılar uygulamanın tel aracının ürettiği
   komutlarla yapılır: bacak–delik temasları ve atlama telleri.
2. **Ağ karşılaştırması.** Kurulan projenin elektriksel ağları (breadboard şeritleri üzerinden) tarifin ağlarıyla
   karşılaştırılır. Fazladan ya da eksik tek bir bağlantı devreyi reddettirir.
3. **Benzetim.** Devre, kaydedildiği analiz ayarlarıyla, uygulamanın kullandığı yoldan çalıştırılır
   (istek → devre çevirici → `@notreda/simulation` motoru → sonuç çevirici). Etkileşimli devrelerde her denetim,
   tarifin belirttiği durumda (ör. "butona basılıyken") çalışan benzetime uygulamanın gönderdiği güncellemeyle
   yapılır; zamanlanmış eylemler (ör. "50 ms'de butona bas") motorun olay kuyruğuna girer.
4. **Denetim.** Tarifteki her beklenen değer benzetimle karşılaştırılır. Beklenen değerler **el hesabıdır**:
   formülü tarifte yazılıdır ve kütüphane dizinine de girer; hiçbir beklenen değer benzetim çıktısından
   kopyalanmamıştır. Varsayılan tolerans %2'dir; her denetim kendi toleransını belirtebilir.
5. **Tanılamalar.** Benzetim uyarı ya da hata düzeyinde bir tanılama verirse (aşırı güç, aşırı akım, boşta düğüm,
   bağlanmamış bacak …) devre reddedilir. Bir tanılamayı bilerek gösteren iki devre bunu tarifinde açıkça
   belirtir (`allowedDiagnostics`): sigortanın attığı devre ve seri iki kondansatörün boşta kalan orta düğümü.
6. **Yazım.** Kimlikler ve tarihler sabittir: kütüphane iki kez kurulduğunda aynı dosyalar çıkar.

Denetim türleri: düğüm gerilimi, bacak akımı, bileşenin bildirdiği nicelik (LED parlaklığı, motor devri, ölçü
aleti göstergesi, mikrodenetleyici bacağı …), lojik seviye, frekans, görev oranı, dalga biçiminin en büyük / en
küçük / ortalama / tepeden tepeye değeri, AC kazancı ve bir seviyeye ulaşma süresi.

## Yeni devre eklemek

1. `src/catalog/<konu>.ts` dosyasına bir `CircuitRecipe` ekleyin: kimlik (küçük harf, rakam, tire), başlık,
   düzey (1–3), konu sözcükleri, özet, açıklama paragrafları, "deneyin" önerileri, parçalar, ağlar, toprak
   bacağı, analiz ve denetimler.
2. Beklenen değerleri elle hesaplayın ve formülünü yazın. Pilin iç direnci (9 V pil 1,7 Ω), üretecin çıkış
   direnci (50 Ω), ölçü aletinin giriş direnci (10 MΩ) gibi parça özelliklerini hesaba katın; sabitler
   `parts.ts` ve `helpers.ts` içindedir.
3. `node scripts/run-ts-module.mjs education/src/generate.ts <kimlik> --verbose` ile doğrulayın. Beklenen değer
   tutmuyorsa nedenini bulun; **beklenen değeri benzetime uydurmayın**. Fark gerçek bir model sınırıysa tarifte
   ve `KNOWN_LIMITATIONS.md`'de belirtilir; motor hatasıysa motor düzeltilir.
4. `npm run circuits`, `npm run assets:sync`, ardından `npm run test:integration`.

Aynı devrenin yalnız değerleri değiştirilmiş kopyaları ayrı devre sayılmaz; her tarif ayrı bir kavramı ya da
ayrı bir devre topolojisini gösterir.

## İçerik, dil ve kaynaklar

Başlıklar, açıklamalar ve formüller Türkçedir (arayüz İngilizceye çevrilse de eğitim metinleri şimdilik yalnız
Türkçedir). Bütün devreler, metinler ve sayısal örnekler bu proje için özgün olarak yazılmıştır; kaynakların
ve lisans durumunun ayrıntısı `SOURCES.md` dosyasındadır.

Devreler eğitim amaçlıdır. Benzetim sonuçları ve tasarım kuralı denetimleri, gerçek bir devrenin elektriksel
güvenliğinin güvencesi değildir; şebeke gerilimiyle çalışan hiçbir devre kütüphanede yer almaz.
