# Sayısal Doğruluk Raporu (ACCURACY_REPORT)

Bu dosya `npm run reports` (scripts/generate-reports.ts) tarafından, otomatik testlerin çalışma sırasında kaydettiği
GERÇEK ölçümlerden (`reports/accuracy/*.json`) üretilir. Değerler elle yazılmamıştır.

- Ölçüm sayısı: **844** (geçen: 844, kalan: 0)
- Kaynak test koşusu: 2026-12-24T07:41:46.220Z — 1424/1437 test geçti

## Yöntem

- Her ölçüm, motor çıktısını motordan BAĞIMSIZ bir referansla karşılaştırır: kapalı biçimli analitik çözüm,
  bağımsız skaler kök bulma (ikiye bölme / Lambert W), veri sayfası formülü, komut çevrim sayımı veya bağımsız bir
  benzetici (ngspice 45.2 — `eecircuit-engine` WebAssembly derlemesi, yalnızca geliştirme bağımlılığı).
- "Göreli hata" = |ölçülen − referans| / |referans|; referans 0 ise mutlak hata kullanılır. Tolerans türü her satırda belirtilir.
- Aynı uygulama hiçbir ölçümde beklenen değerin tek kaynağı değildir.
- Toleranslar model sınıfına göre seçilmiştir: doğrusal cebirsel çözümler için makine duyarlığına yakın, zaman tümlevleme
  ve basitleştirilmiş davranışsal modeller için yöntemin/modelin belgelenen hata mertebesinde.
- Bu rapor fiziksel donanımla karşılaştırma İÇERMEZ; modellerin gerçek parçalara uygunluğu COMPONENT_COMPATIBILITY.md içinde ayrıca sınıflandırılır.

## Özet

| Alan | Ölçüm | Geçen | En büyük göreli hata | En büyük mutlak hata (mutlak toleranslı ölçümler) |
|---|---:|---:|---:|---:|
| Doğrusal cebir (yoğun ve seyrek LU, karmaşık sayılar) | 22 | 22 | 2,89e-16 | 8,12e-15 |
| DC — doğrusal devreler | 73 | 73 | 1,47e-15 | 8,88e-15 |
| DC — doğrusal olmayan aygıtlar | 79 | 79 | 3,33e-7 | 1,60e-10 |
| AC — küçük sinyal frekans analizi | 39 | 39 | 7,90e-7 | 4,56e-2 |
| Geçici durum analizi | 31 | 31 | 8,39e-4 | 3,48e-2 |
| Sayısal mantık (zamanlama) | 13 | 13 | — | 2,22e-16 |
| Karma sinyal | 26 | 26 | 4,30e-4 | 2,50e-8 |
| Tümdevre modelleri (işlemsel yükselteçler, karşılaştırıcı, NE555) | 33 | 33 | 8,63e-3 | 1,16e-3 |
| Sensör modelleri | 17 | 17 | 6,38e-14 | — |
| Çıkış bileşenleri (motor, röle, gösterge, sürücü) | 45 | 45 | 5,57e-4 | 8,00e-7 |
| Sanal laboratuvar cihazları | 30 | 30 | 1,33e-4 | 1,06e-8 |
| SPICE içe aktarma / üretme | 14 | 14 | 5,83e-4 | 2,98e-9 |
| Bağımsız benzetici karşılaştırması (ngspice 45.2, WebAssembly) | 27 | 27 | 3,34e-7 | 1,94e-5 |
| Mikrodenetleyici emülasyonu (ATmega328P) | 34 | 34 | 4,20e-3 | 1,04e-5 |
| Örnek devreler (19 zorunlu örnek) | 71 | 71 | 1,15e-2 | 5,64e-2 |
| bench-instruments | 29 | 29 | 6,67e-4 | 4,67e-1 |
| digital-logic-family | 96 | 96 | — | 0 |
| links | 2 | 2 | — | 8,33e-2 |
| models-drivers | 25 | 25 | 9,08e-5 | — |
| models-extended | 60 | 60 | 7,78e-3 | 4,70e-2 |
| models-families | 59 | 59 | 8,91e-3 | 2,25e-9 |
| models-negative-regulators | 9 | 9 | 1,24e-8 | — |
| timers | 10 | 10 | 2,97e-2 | — |

## Doğrusal cebir (yoğun ve seyrek LU, karmaşık sayılar)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| karmaşık bölme gerçek kısım | -1 | -1 | 0 (mutlak) | 1,00e-15 | elle hesap | geçti |
| karmaşık bölme sanal kısım | 2 | 2 | 0 (mutlak) | 1,00e-15 | elle hesap | geçti |
| \|3+4j\| | 5 | 5 | 0 (göreli) | 1,00e-15 | Pisagor üçlüsü | geçti |
| arg(1+j) | 0,7853982 | 0,7853982 | 0 (göreli) | 1,00e-15 | atan(1) | geçti |
| exp(jπ) gerçek | -1 | -1 | 0 (mutlak) | 1,00e-15 | Euler özdeşliği | geçti |
| exp(jπ) sanal | 0 | 1,224647e-16 | 1,22e-16 (mutlak) | 2,00e-16 | Euler özdeşliği | geçti |
| yoğun 3×3 x | 2 | 2 | 0 (göreli) | 1,00e-14 | elle çözüm | geçti |
| yoğun 3×3 y | 3 | 3 | 1,48e-16 (göreli) | 1,00e-14 | elle çözüm | geçti |
| yoğun 3×3 z | -1 | -1 | 1,11e-16 (göreli) | 1,00e-14 | elle çözüm | geçti |
| yoğun LU göreli artık (n=5,20,60) | 0 | 8,120427e-15 | 8,12e-15 (mutlak) | 1,00e-12 | ‖Ax−b‖∞/‖b‖∞ | geçti |
| karmaşık yoğun LU artığı (n=12) | 0 | 1,678295e-16 | 1,68e-16 (mutlak) | 1,00e-13 | ‖Ax−b‖∞ | geçti |
| seyrek LU Poisson (n=200) en büyük hata | 0 | 1,332268e-15 | 1,33e-15 (mutlak) | 1,00e-12 | analitik u = x(1−x)/2 | geçti |
| seyrek LU − yoğun LU en büyük fark | 0 | 7,660539e-15 | 7,66e-15 (mutlak) | 1,00e-9 | bağımsız yoğun LU uygulaması | geçti |
| seyrek yeniden ayrıştırma göreli artığı | 0 | 1,270703e-15 | 1,27e-15 (mutlak) | 1,00e-10 | ‖Ax−b‖∞/‖b‖∞ | geçti |
| MNA bölücü Vout (yoğun) | 9 V | 9 V | 0 (göreli) | 1,00e-13 | 12·3k/(1k+3k) | geçti |
| MNA bölücü kaynak akımı (yoğun) | -0,003 A | -0,003 A | 2,89e-16 (göreli) | 1,00e-13 | −12/(4k) | geçti |
| MNA bölücü Vout (seyrek) | 9 V | 9 V | 0 (göreli) | 1,00e-13 | 12·3k/(1k+3k) | geçti |
| MNA bölücü kaynak akımı (seyrek) | -0,003 A | -0,003 A | 0 (göreli) | 1,00e-13 | −12/(4k) | geçti |
| karmaşık RC Vout gerçek (dense) | 0,5 | 0,5 | 0 (göreli) | 1,00e-12 | 1/(1+jωRC) | geçti |
| karmaşık RC Vout sanal (dense) | -0,5 | -0,5 | 0 (göreli) | 1,00e-12 | 1/(1+jωRC) | geçti |
| karmaşık RC Vout gerçek (sparse) | 0,5 | 0,5 | 0 (göreli) | 1,00e-12 | 1/(1+jωRC) | geçti |
| karmaşık RC Vout sanal (sparse) | -0,5 | -0,5 | 0 (göreli) | 1,00e-12 | 1/(1+jωRC) | geçti |

## DC — doğrusal devreler

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| tek direnç: düğüm gerilimi | 5 V | 5 V | 0 (göreli) | 1,00e-12 | V = Vs | geçti |
| tek direnç: akım | 0,005 A | 0,005 A | 0 (göreli) | 1,00e-12 | I = V/R | geçti |
| tek direnç: güç | 0,025 W | 0,025 W | 0 (göreli) | 1,00e-12 | P = V²/R | geçti |
| tek direnç: kaynak gücü | -0,025 W | -0,025 W | 0 (göreli) | 1,00e-12 | P = −V·I | geçti |
| tek direnç: kaynak akımı | 0,005 A | 0,005 A | 0 (göreli) | 1,00e-12 | I = V/R | geçti |
| tek direnç: eşdeğer direnç | 1000 Ω | 1000 Ω | 0 (göreli) | 1,00e-12 | Req = R | geçti |
| tek direnç: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| tek direnç: güç dengesi ΣP | 0 W | 0 W | 0 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| mühendislik gösterimi: akım | 0,001914894 A | 0,001914894 A | 0 (göreli) | 1,00e-12 | 9/4700 | geçti |
| seri: akım | 0,002 A | 0,002 A | 0 (göreli) | 1,00e-12 | V/(R1+R2+R3) | geçti |
| seri: V(n2) | 10 V | 10 V | 0 (göreli) | 1,00e-12 | Vs − I·R1 | geçti |
| seri: V(n3) | 6 V | 6 V | 0 (göreli) | 1,00e-12 | I·R3 | geçti |
| seri: eşdeğer direnç | 6000 Ω | 6000 Ω | 0 (göreli) | 1,00e-12 | R1+R2+R3 | geçti |
| seri: KVL (düşümlerin toplamı) | 12 V | 12 V | 0 (göreli) | 1,00e-12 | Kirchhoff gerilim yasası | geçti |
| seri: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| seri: güç dengesi ΣP | 0 W | 0 W | 0 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| paralel: eşdeğer direnç | 59,9768 Ω | 59,9768 Ω | 0 (göreli) | 1,00e-12 | 1/(1/R1+1/R2+1/R3) | geçti |
| paralel: I(R2) | 0,04545455 A | 0,04545455 A | 0 (göreli) | 1,00e-12 | V/R2 | geçti |
| paralel: toplam akım | 0,1667311 A | 0,1667311 A | 0 (göreli) | 1,00e-12 | V/Req | geçti |
| paralel: toplam güç | 1,667311 W | 1,667311 W | 1,33e-16 (göreli) | 1,00e-12 | V²/Req | geçti |
| paralel: KCL artığı (en büyük \|ΣI\|) | 0 A | 1,040834e-17 A | 1,04e-17 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| paralel: güç dengesi ΣP | 0 W | 1,387779e-16 W | 1,39e-16 (mutlak) | 3,33e-12 | enerji korunumu | geçti |
| gerilim bölücü: Vout | 2,877551 V | 2,877551 V | 1,54e-16 (göreli) | 1,00e-12 | Vs·R2/(R1+R2) | geçti |
| gerilim bölücü: KCL artığı (en büyük \|ΣI\|) | 0 A | 1,084202e-19 A | 1,08e-19 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| gerilim bölücü: güç dengesi ΣP | 0 W | -2,168404e-19 W | 2,17e-19 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| iç dirençli pil: uç gerilimi | 8 V | 8 V | 0 (göreli) | 1,00e-12 | Vs·RL/(RL+Ri) | geçti |
| iç dirençli pil: akım | 1 A | 1 A | 0 (göreli) | 1,00e-12 | Vs/(RL+Ri) | geçti |
| iki kaynak: V(a) | 6,818182 V | 6,818182 V | 0 (göreli) | 1,00e-12 | düğüm gerilimi yöntemi | geçti |
| iki kaynak: I(V1) | 0,003181818 A | 0,003181818 A | 2,73e-16 (göreli) | 1,00e-12 | (V1−Va)/R1 | geçti |
| iki kaynak: I(V2) | -9,090909e-4 A | -9,090909e-4 A | 5,96e-16 (göreli) | 1,00e-12 | (V2−Va)/R2 | geçti |
| iki kaynak: KCL artığı (en büyük \|ΣI\|) | 0 A | 1,301043e-18 A | 1,30e-18 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| iki kaynak: güç dengesi ΣP | 0 W | 1,214306e-17 W | 1,21e-17 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| akım kaynağı: V(n1) | 1,5 V | 1,5 V | 0 (göreli) | 1,00e-12 | I·(R1∥R2) | geçti |
| akım kaynağı: I(R1) | 0,0015 A | 0,0015 A | 0 (göreli) | 1,00e-12 | akım bölücü | geçti |
| akım kaynağı: verilen güç | 0,003 W | 0,003 W | 0 (göreli) | 1,00e-12 | I²·(R1∥R2) | geçti |
| akım kaynağı: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| akım kaynağı: güç dengesi ΣP | 0 W | 2,168404e-19 W | 2,17e-19 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| süperpozisyon: V(a) | 14,4 V | 14,4 V | 1,23e-16 (göreli) | 1,00e-12 | süperpozisyon | geçti |
| süperpozisyon: KCL artığı (en büyük \|ΣI\|) | 0 A | 8,673617e-19 A | 8,67e-19 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| süperpozisyon: güç dengesi ΣP | 0 W | 6,938894e-18 W | 6,94e-18 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| Wheatstone dengesiz: V(a) | 6,580645 V | 6,580645 V | 1,35e-16 (göreli) | 1,00e-12 | Cramer kuralı (2×2) | geçti |
| Wheatstone dengesiz: V(b) | 5,935484 V | 5,935484 V | 0 (göreli) | 1,00e-12 | Cramer kuralı (2×2) | geçti |
| Wheatstone dengesiz: köprü akımı | 1,290323e-4 A | 1,290323e-4 A | 1,47e-15 (göreli) | 1,00e-11 | (Va−Vb)/R5 | geçti |
| Wheatstone dengesiz: KCL artığı (en büyük \|ΣI\|) | 0 A | 1,301043e-18 A | 1,30e-18 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| Wheatstone dengesiz: güç dengesi ΣP | 0 W | 1,165517e-17 W | 1,17e-17 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| Wheatstone dengeli: köprü akımı | 0 A | 0 A | 0 (mutlak) | 1,00e-15 | denge koşulu | geçti |
| Wheatstone dengeli: V(a) | 6,666667 V | 6,666667 V | 0 (göreli) | 1,00e-12 | Vs·R2/(R1+R2) | geçti |
| VCVS: çıkış gerilimi | 2,5 V | 2,5 V | 0 (göreli) | 1,00e-12 | kazanç·Vin | geçti |
| VCVS: yük akımı | 0,005 A | 0,005 A | 0 (göreli) | 1,00e-12 | Vout/RL | geçti |
| VCVS: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| VCVS: güç dengesi ΣP | 0 W | 0 W | 0 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| VCCS: çıkış gerilimi | 3 V | 3 V | 0 (göreli) | 1,00e-12 | gm·Vin·RL | geçti |
| VCCS: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| VCCS: güç dengesi ΣP | 0 W | 0 W | 0 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| CCCS: çıkış gerilimi | 1 V | 1 V | 0 (göreli) | 1,00e-12 | β·Ic·RF | geçti |
| CCVS: çıkış gerilimi | 5 V | 5 V | 0 (göreli) | 1,00e-12 | r·Ic | geçti |
| CCCS/CCVS: KCL artığı (en büyük \|ΣI\|) | 0 A | 0 A | 0 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| CCCS/CCVS: güç dengesi ΣP | 0 W | 0 W | 0 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| potansiyometre konum 0: V(kol) | 5 V | 5 V | 0 (mutlak) | 1,00e-11 | Vs·Ralt/(Rüst+Ralt) | geçti |
| potansiyometre konum 0.25: V(kol) | 3,75 V | 3,75 V | 0 (mutlak) | 1,00e-11 | Vs·Ralt/(Rüst+Ralt) | geçti |
| potansiyometre konum 0.5: V(kol) | 2,5 V | 2,5 V | 0 (mutlak) | 1,00e-11 | Vs·Ralt/(Rüst+Ralt) | geçti |
| potansiyometre konum 0.8: V(kol) | 1 V | 1 V | 0 (mutlak) | 1,00e-11 | Vs·Ralt/(Rüst+Ralt) | geçti |
| potansiyometre konum 1: V(kol) | 5,000000e-7 V | 5,000000e-7 V | 0 (mutlak) | 1,00e-11 | Vs·Ralt/(Rüst+Ralt) | geçti |
| anahtar kapalı: akım | 0,00499995 A | 0,00499995 A | 1,73e-16 (göreli) | 1,00e-12 | V/(R+Ron) | geçti |
| anahtar açık: akım | 4,999995e-9 A | 4,999995e-9 A | 1,65e-16 (göreli) | 1,00e-9 | V/(R+Roff) | geçti |
| 0 Ω: V(n2) | 3 V | 3 V | 0 (göreli) | 1,00e-12 | ideal kısa devre | geçti |
| 0 Ω: akım | 0,02 A | 0,02 A | 0 (göreli) | 1,00e-12 | V/R1 | geçti |
| R–2R kod 1: Vout | 0,01953125 V | 0,01953125 V | 1,78e-16 (göreli) | 1,00e-11 | Vref·kod/2^N | geçti |
| R–2R kod 85: Vout | 1,660156 V | 1,660156 V | 1,34e-16 (göreli) | 1,00e-11 | Vref·kod/2^N | geçti |
| R–2R kod 128: Vout | 2,5 V | 2,5 V | 1,78e-16 (göreli) | 1,00e-11 | Vref·kod/2^N | geçti |
| R–2R kod 255: Vout | 4,980469 V | 4,980469 V | 1,78e-16 (göreli) | 1,00e-11 | Vref·kod/2^N | geçti |
| ızgara: yoğun − seyrek en büyük fark | 0 V | 8,881784e-15 V | 8,88e-15 (mutlak) | 1,00e-11 | iki bağımsız LU uygulaması | geçti |
| ızgara (seyrek): KCL artığı | 0 A | 7,242471e-17 A | 7,24e-17 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |

## DC — doğrusal olmayan aygıtlar

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| diyot Vs=5 R=1000 Is=1e-14 n=1: Vd | 0,6882983 V | 0,6882983 V | 1,77e-15 (göreli) | 1,00e-9 | Shockley + Lambert W | geçti |
| diyot Vs=5 R=1000 Is=1e-14 n=1: I | 0,004311702 A | 0,004311702 A | 2,39e-14 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vs=5 R=1000 Is=1e-14 n=1: KCL artığı | 0 A | 1,032160e-16 A | 1,03e-16 (mutlak) | 4,31e-12 | Kirchhoff akım yasası | geçti |
| diyot Vs=0.4 R=100 Is=1e-14 n=1: Vd | 0,3999942 V | 0,3999942 V | 1,39e-16 (göreli) | 1,00e-9 | Shockley + Lambert W | geçti |
| diyot Vs=0.4 R=100 Is=1e-14 n=1: I | 5,771676e-8 A | 5,771676e-8 A | 2,41e-15 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vs=0.4 R=100 Is=1e-14 n=1: KCL artığı | 0 A | 3,968680e-19 A | 3,97e-19 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| diyot Vs=12 R=470 Is=3.5e-9 n=1.85: Vd | 0,7480619 V | 0,7480619 V | 3,23e-13 (göreli) | 1,00e-9 | Shockley + Lambert W | geçti |
| diyot Vs=12 R=470 Is=3.5e-9 n=1.85: I | 0,02394029 A | 0,02394029 A | 5,11e-12 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vs=12 R=470 Is=3.5e-9 n=1.85: KCL artığı | 0 A | 1,228496e-13 A | 1,23e-13 (mutlak) | 2,39e-11 | Kirchhoff akım yasası | geçti |
| diyot Vs=100 R=10 Is=1e-12 n=1.5: Vd | 1,15316 V | 1,15316 V | 5,39e-15 (göreli) | 1,00e-9 | Shockley + Lambert W | geçti |
| diyot Vs=100 R=10 Is=1e-12 n=1.5: I | 9,884684 A | 9,884684 A | 8,99e-16 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vs=100 R=10 Is=1e-12 n=1.5: KCL artığı | 0 A | 8,881784e-15 A | 8,88e-15 (mutlak) | 9,88e-9 | Kirchhoff akım yasası | geçti |
| diyot Vs=0.05 R=1000000 Is=1e-9 n=2: Vd | 0,04843346 V | 0,04843346 V | 2,92e-13 (göreli) | 1,00e-9 | Shockley + Lambert W | geçti |
| diyot Vs=0.05 R=1000000 Is=1e-9 n=2: I | 1,566537e-9 A | 1,566537e-9 A | 4,51e-13 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vs=0.05 R=1000000 Is=1e-9 n=2: KCL artığı | 0 A | 1,483631e-20 A | 1,48e-20 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| ters diyot: akım | -2,000000e-9 A | -2,000000e-9 A | 0 (göreli) | 1,00e-9 | I = −Is (V ≪ −Vt) | geçti |
| RS diyot: akım | 0,04051563 A | 0,04051563 A | 2,00e-13 (göreli) | 1,00e-8 | Lambert W (R + RS) | geçti |
| RS diyot: uç gerilimi | 0,9484369 V | 0,9484369 V | 8,52e-13 (göreli) | 1,00e-9 | Vj + I·RS | geçti |
| diyot (gmin = 1 pS): Vd | 0,6882983 V | 0,6882983 V | 5,92e-12 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| diyot Vf @ -20 °C, 1 mA | 0,730775 V | 0,730775 V | 2,18e-11 (göreli) | 1,00e-9 | Vf = Vt(T)·ln(I/Is(T) + 1) | geçti |
| diyot Vf @ 25 °C, 1 mA | 0,6507528 V | 0,6507528 V | 1,71e-16 (göreli) | 1,00e-9 | Vf = Vt(T)·ln(I/Is(T) + 1) | geçti |
| diyot Vf @ 85 °C, 1 mA | 0,5413568 V | 0,5413568 V | 0 (göreli) | 1,00e-9 | Vf = Vt(T)·ln(I/Is(T) + 1) | geçti |
| 1n4148 Vf @ 0.01 A | 0,7125682 V | 0,7125682 V | 4,67e-16 (göreli) | 1,00e-9 | n·Vt·ln(I/Is + 1) + I·RS (ön ayar parametreleriyle) | geçti |
| 1n4007 Vf @ 1 A | 0,9297855 V | 0,9297855 V | 1,19e-16 (göreli) | 1,00e-9 | n·Vt·ln(I/Is + 1) + I·RS (ön ayar parametreleriyle) | geçti |
| 1n5819 Vf @ 1 A | 0,4521277 V | 0,4521277 V | 2,46e-16 (göreli) | 1,00e-9 | n·Vt·ln(I/Is + 1) + I·RS (ön ayar parametreleriyle) | geçti |
| LED red: Vf @ 20 mA | 2 V | 2 V | 1,29e-11 (göreli) | 1,00e-9 | anma noktası tanımı (Vf, If) | geçti |
| LED red: normalize parlaklık @ 20 mA | 1 | 1 | 1,00e-10 (mutlak) | 1,00e-9 | I/I_anma | geçti |
| LED green: Vf @ 20 mA | 2,2 V | 2,2 V | 1,49e-11 (göreli) | 1,00e-9 | anma noktası tanımı (Vf, If) | geçti |
| LED green: normalize parlaklık @ 20 mA | 1 | 1 | 1,10e-10 (mutlak) | 1,00e-9 | I/I_anma | geçti |
| LED blue: Vf @ 20 mA | 3,2 V | 3,2 V | 1,74e-11 (göreli) | 1,00e-9 | anma noktası tanımı (Vf, If) | geçti |
| LED blue: normalize parlaklık @ 20 mA | 1 | 1 | 1,60e-10 (mutlak) | 1,00e-9 | I/I_anma | geçti |
| LED white: Vf @ 20 mA | 3,2 V | 3,2 V | 1,74e-11 (göreli) | 1,00e-9 | anma noktası tanımı (Vf, If) | geçti |
| LED white: normalize parlaklık @ 20 mA | 1 | 1 | 1,60e-10 (mutlak) | 1,00e-9 | I/I_anma | geçti |
| LED infrared: Vf @ 20 mA | 1,25 V | 1,25 V | 1,78e-16 (göreli) | 1,00e-9 | anma noktası tanımı (Vf, If) | geçti |
| LED infrared: normalize parlaklık @ 20 mA | 1 | 1 | 0 (mutlak) | 1,00e-9 | I/I_anma | geçti |
| LED+R: akım | 0,01394099 A | 0,01394099 A | 2,59e-14 (göreli) | 1,00e-8 | Lambert W (R + rs) | geçti |
| LED+R: LED gerilimi | 1,932983 V | 1,932983 V | 3,69e-14 (göreli) | 1,00e-9 | Vj + I·rs | geçti |
| LED+R: normalize parlaklık | 0,6970493 | 0,6970493 | 2,60e-14 (göreli) | 1,00e-8 | I/I_anma | geçti |
| RGB cathode: kırmızı parlaklık | 1 | 1 | 0 (göreli) | 1,00e-7 | Lambert W / I_anma | geçti |
| RGB cathode: yeşil parlaklık | 0,9566286 | 0,9566286 | 3,48e-16 (göreli) | 1,00e-7 | Lambert W / I_anma | geçti |
| RGB anode: kırmızı parlaklık | 1 | 1 | 6,88e-15 (göreli) | 1,00e-7 | Lambert W / I_anma | geçti |
| RGB anode: yeşil parlaklık | 0,9566286 | 0,9566286 | 4,06e-14 (göreli) | 1,00e-7 | Lambert W / I_anma | geçti |
| zener 5.1 V: V @ Izt | 5,1 V | 5,1 V | 2,08e-13 (göreli) | 1,00e-9 | kırılma tanımı I(−Vz) = −Izt | geçti |
| zener 3.3 V: V @ Izt | 3,3 V | 3,3 V | 3,22e-13 (göreli) | 1,00e-9 | kırılma tanımı I(−Vz) = −Izt | geçti |
| zener 12 V: V @ Izt | 12 V | 12 V | 2,97e-11 (göreli) | 1,00e-9 | kırılma tanımı I(−Vz) = −Izt | geçti |
| zener regülatör: Vout | 5,116569 V | 5,116569 V | 3,75e-12 (göreli) | 1,00e-9 | Lambert W (Thevenin eşdeğeri) | geçti |
| zener regülatör: zener akımı | 0,009529028 A | 0,009529028 A | 7,47e-10 (göreli) | 1,00e-8 | Lambert W (Thevenin eşdeğeri) | geçti |
| zener dinamik empedans | 7 Ω | 7,000002 Ω | 3,33e-7 (göreli) | 1,00e-5 | Nbv·Vt/Izt | geçti |
| zener ileri gerilim @ 1 mA | 0,6507528 V | 0,6507528 V | 1,71e-16 (göreli) | 1,00e-9 | Vt·ln(I/Is + 1) | geçti |
| NPN aktif: Vbe | 0,629487 V | 0,629487 V | 1,94e-15 (göreli) | 1,00e-9 | Ebers–Moll + Lambert W | geçti |
| NPN aktif: Ib | 4,370513e-6 A | 4,370513e-6 A | 7,75e-16 (göreli) | 1,00e-8 | Ebers–Moll + Lambert W | geçti |
| NPN aktif: Ic | 4,370513e-4 A | 4,370513e-4 A | 8,68e-16 (göreli) | 1,00e-8 | Ic = Bf·(Ib + Is/Br) + Is·(1 + 1/Br) | geçti |
| NPN aktif: Vc | 9,562949 V | 9,562949 V | 1,86e-16 (göreli) | 1,00e-8 | Vcc − Ic·Rc | geçti |
| NPN aktif: KCL artığı | 0 A | 1,301043e-18 A | 1,30e-18 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| PNP aktif: Vbe | -0,629487 V | -0,629487 V | 1,94e-15 (göreli) | 1,00e-9 | Ebers–Moll + Lambert W | geçti |
| PNP aktif: Ib | -4,370513e-6 A | -4,370513e-6 A | 7,75e-16 (göreli) | 1,00e-8 | Ebers–Moll + Lambert W | geçti |
| PNP aktif: Ic | -4,370513e-4 A | -4,370513e-4 A | 8,68e-16 (göreli) | 1,00e-8 | Ic = Bf·(Ib + Is/Br) + Is·(1 + 1/Br) | geçti |
| PNP aktif: Vc | -9,562949 V | -9,562949 V | 1,86e-16 (göreli) | 1,00e-8 | Vcc − Ic·Rc | geçti |
| PNP aktif: KCL artığı | 0 A | 1,301043e-18 A | 1,30e-18 (mutlak) | 1,00e-12 | Kirchhoff akım yasası | geçti |
| NPN doyma: VCE(sat) özdeşliği | 0,06990537 V | 0,06990537 V | 9,19e-12 (göreli) | 1,00e-7 | Ebers–Moll VCE(sat) kapalı biçimi | geçti |
| NPN doyma: Vbe (ikiye bölme) | 0,6953682 V | 0,6953682 V | 7,30e-12 (göreli) | 1,00e-9 | Ebers–Moll, iç içe ikiye bölme | geçti |
| NPN doyma: Vce (ikiye bölme) | 0,06990537 V | 0,06990537 V | 7,31e-11 (göreli) | 1,00e-8 | Ebers–Moll, iç içe ikiye bölme | geçti |
| NPN Early: Vc | 9,485538 V | 9,485538 V | 3,75e-16 (göreli) | 1,00e-8 | Gummel–Poon (VAF), iç içe ikiye bölme | geçti |
| NPN Early: Vbe | 0,629487 V | 0,629487 V | 1,76e-16 (göreli) | 1,00e-9 | Gummel–Poon (VAF), iç içe ikiye bölme | geçti |
| yayıcı izleyici: Vout | 4,311956 V | 4,311956 V | 0 (göreli) | 1,00e-9 | Ebers–Moll, ikiye bölme | geçti |
| yayıcı izleyici: güç dengesi ΣP | 0 W | 3,261280e-16 W | 3,26e-16 (mutlak) | 1,00e-12 | enerji korunumu | geçti |
| mosfet-n doyma: Id | 0,001 A | 0,001 A | 0 (göreli) | 1,00e-10 | β/2·Vov² | geçti |
| mosfet-n doyma: Vd | 9 V | 9 V | 0 (göreli) | 1,00e-10 | Vdd − Id·Rd | geçti |
| mosfet-p doyma: Id | -0,001 A | -0,001 A | 0 (göreli) | 1,00e-10 | β/2·Vov² | geçti |
| mosfet-p doyma: Vd | -9 V | -9 V | 0 (göreli) | 1,00e-10 | Vdd − Id·Rd | geçti |
| mosfet-n doğrusal: Vds | 0,6101331 V | 0,6101331 V | 5,46e-16 (göreli) | 1,00e-9 | x² − 17x + 10 = 0 | geçti |
| mosfet-n doğrusal: Id | 0,009389867 A | 0,009389867 A | 0 (göreli) | 1,00e-9 | (Vdd − Vds)/Rd | geçti |
| mosfet-p doğrusal: Vds | -0,6101331 V | -0,6101331 V | 5,46e-16 (göreli) | 1,00e-9 | x² − 17x + 10 = 0 | geçti |
| mosfet-p doğrusal: Id | -0,009389867 A | -0,009389867 A | 0 (göreli) | 1,00e-9 | (Vdd − Vds)/Rd | geçti |
| NMOS λ: Id | 0,001176471 A | 0,001176471 A | 1,84e-16 (göreli) | 1,00e-10 | kapalı biçim | geçti |
| gövde diyodu: akım | 0,004429329 A | 0,004429329 A | 1,33e-11 (göreli) | 1,00e-8 | Shockley + Lambert W | geçti |
| 20 diyot zinciri: akım | 0,008720857 A | 0,008720857 A | 3,46e-14 (göreli) | 1,00e-8 | Lambert W (n = 20) | geçti |
| 20 diyot zinciri: diyot başına gerilim | 0,7063957 V | 0,7063957 V | 9,43e-16 (göreli) | 1,00e-8 | eşit paylaşım | geçti |
| köprü doğrultucu: yük akımı | 0,0215547 A | 0,0215547 A | 2,20e-13 (göreli) | 1,00e-7 | Lambert W (iki seri diyot; ters diyot sızıntısı ihmal) | geçti |

## AC — küçük sinyal frekans analizi

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| RC alçak geçiren: en büyük karmaşık hata | 0 | 3,092437e-16 | 3,09e-16 (mutlak) | 1,00e-10 | 1/(1+jωRC) | geçti |
| RC alçak geçiren: en büyük faz hatası | 0 ° | 1,421085e-14 ° | 1,42e-14 (mutlak) | 1,00e-8 | −atan(ωRC) | geçti |
| RC alçak geçiren: −3 dB kesim frekansı | 1000 Hz | 1000 Hz | 2,68e-11 (göreli) | 1,00e-8 | 1/(2πRC) | geçti |
| RC alçak geçiren: \|H(fc)\| | 0,7071068 | 0,7071068 | 0 (göreli) | 1,00e-12 | 1/√2 | geçti |
| RC alçak geçiren: faz(fc) | -45 ° | -45 ° | 0 (mutlak) | 1,00e-9 | −45° | geçti |
| RC alçak geçiren: \|H(fc)\| dB | -3,0103 dB | -3,0103 dB | 4,44e-16 (mutlak) | 1,00e-10 | 20·log10(1/√2) | geçti |
| RC alçak geçiren: yüksek frekans eğimi | -20 dB/onluk | -19,95722 dB/onluk | 4,28e-2 (mutlak) | 5,00e-2 | tek kutup | geçti |
| RC yüksek geçiren: en büyük karmaşık hata | 0 | 3,222381e-16 | 3,22e-16 (mutlak) | 1,00e-10 | jωRC/(1+jωRC) | geçti |
| RC yüksek geçiren: −3 dB kesim frekansı | 1000 Hz | 1000 Hz | 3,57e-11 (göreli) | 1,00e-8 | 1/(2πRC) | geçti |
| giriş fazı: \|H\| | 0,7071068 | 0,7071068 | 3,14e-16 (göreli) | 1,00e-12 | 1/(1+jωRC) | geçti |
| giriş fazı: faz(H) | -45 ° | -45 ° | 0 (mutlak) | 1,00e-9 | 1/(1+jωRC) | geçti |
| giriş fazı: \|Vout\| | 1,767767 | 1,767767 | 1,26e-16 (göreli) | 1,00e-12 | \|Vin\|·\|H\| | geçti |
| giriş fazı: faz(Vout) | -15 ° | -15 ° | 1,24e-14 (mutlak) | 1,00e-9 | faz(Vin) + faz(H) | geçti |
| RL alçak geçiren: en büyük karmaşık hata | 0 | 1,272222e-14 | 1,27e-14 (mutlak) | 1,00e-10 | R/(R+jωL) | geçti |
| RL alçak geçiren: −3 dB kesim frekansı | 1000 Hz | 1000 Hz | 3,57e-11 (göreli) | 1,00e-8 | R/(2πL) | geçti |
| RL yüksek geçiren (DCR): en büyük karmaşık hata | 0 | 2,860458e-16 | 2,86e-16 (mutlak) | 1,00e-10 | (Rs+jωL)/(R+Rs+jωL) | geçti |
| seri RLC (R): en büyük karmaşık hata | 0 | 3,385099e-12 | 3,39e-12 (mutlak) | 1,00e-9 | R/(R+jωL+1/jωC) | geçti |
| seri RLC (R): rezonans frekansı | 5032,921 Hz | 5032,921 Hz | 7,82e-10 (göreli) | 1,00e-6 | 1/(2π√LC) | geçti |
| seri RLC (R): rezonansta \|H\| | 1 | 1 | 2,22e-16 (göreli) | 1,00e-9 | saf dirençli | geçti |
| seri RLC (R): bant genişliği | 795,7747 Hz | 795,7747 Hz | 1,49e-11 (göreli) | 1,00e-6 | R/(2πL) | geçti |
| seri RLC (R): kalite faktörü | 6,324555 | 6,324555 | 7,67e-10 (göreli) | 1,00e-6 | √(L/C)/R | geçti |
| seri RLC (R): rezonansta faz | 0 ° | 7,954417e-14 ° | 7,95e-14 (mutlak) | 1,00e-6 | X_L = X_C | geçti |
| seri RLC (C): en büyük karmaşık hata | 0 | 4,925547e-15 | 4,93e-15 (mutlak) | 1,00e-9 | (1/jωC)/(R+jωL+1/jωC) | geçti |
| seri RLC (C): tepe frekansı | 5001,367 Hz | 5001,367 Hz | 1,22e-9 (göreli) | 1,00e-6 | f0·√(1 − 1/(2Q²)) | geçti |
| seri RLC (C): tepe genliği | 6,344413 | 6,344413 | 0 (göreli) | 1,00e-8 | Q/√(1 − 1/(4Q²)) | geçti |
| çentik: frekans | 5032,921 Hz | 5032,921 Hz | 5,77e-11 (göreli) | 1,00e-5 | 1/(2π√LC) | geçti |
| çentik: derinlik | 0,001996008 | 0,001996008 | 2,17e-16 (göreli) | 1,00e-6 | Rs/(R+Rs) | geçti |
| paralel RLC: en büyük karmaşık hata | 0 | 9,560915e-16 | 9,56e-16 (mutlak) | 1,00e-8 | I/(1/R + 1/(Rs+jωL) + jωC) | geçti |
| ortak yayıcı: orta bant kazancı | 75,59561 | 75,59555 | 7,90e-7 (göreli) | 1,00e-5 | gm·Rc (10 Hz, kutup 7,96 kHz) | geçti |
| ortak yayıcı: en büyük karmaşık hata | 0 | 4,658519e-16 | 4,66e-16 (mutlak) | 1,00e-7 | −gm·Rc/(1+jωRcCL) | geçti |
| ortak yayıcı: −3 dB bant genişliği | 7957,747 Hz | 7957,747 Hz | 1,85e-11 (göreli) | 1,00e-6 | 1/(2πRcCL) | geçti |
| ortak kaynak: kazanç | 4 | 4 | 0 (göreli) | 1,00e-10 | β·Vov·Rd | geçti |
| diyot küçük sinyal: düşük frekans direnci | 25,69258 Ω | 25,69258 Ω | 5,14e-10 (göreli) | 1,00e-6 | n·Vt/(Id + Is) | geçti |
| diyot küçük sinyal: en büyük karmaşık hata | 0 | 4,012231e-15 | 4,01e-15 (mutlak) | 1,00e-7 | i/(gd + jωC) | geçti |
| RC merdiven (60): yoğun − seyrek en büyük göreli fark | 0 | 2,278945e-14 | 2,28e-14 (mutlak) | 1,00e-7 | iki bağımsız çözücü | geçti |
| üç kademeli RC: en büyük karmaşık hata | 0 | 1,116528e-15 | 1,12e-15 (mutlak) | 1,00e-9 | 1/(s³τ³+5s²τ²+6sτ+1) | geçti |
| üç kademeli RC: yüksek frekans fazı (açılmış) | -270 ° | -269,9544 ° | 4,56e-2 (mutlak) | 1,00e-1 | üç kutup: −270° asimptot | geçti |
| AC kaynak akımı: gerçek kısım | -6,122734e-4 A | -6,122734e-4 A | 0 (göreli) | 1,00e-10 | −V/(R+1/jωC) | geçti |
| AC kaynak akımı: sanal kısım | -4,872317e-4 A | -4,872317e-4 A | 1,11e-16 (göreli) | 1,00e-10 | −V/(R+1/jωC) | geçti |

## Geçici durum analizi

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| RC yüklenme: V(τ)/V∞ | 0,6321206 | 0,6320909 | 4,69e-5 (göreli) | 1,00e-3 | 1 − e⁻¹ = 0,63212 | geçti |
| RC yüklenme: V(5τ) | 4,96631 V | 4,966345 V | 6,95e-6 (göreli) | 1,00e-3 | V(1 − e^(−t/τ)) | geçti |
| RC yüklenme: en büyük hata (tüm dalga) | 0 V | 3,579407e-4 V | 3,58e-4 (mutlak) | 5,00e-3 | V(1 − e^(−t/τ)) | geçti |
| RC yüklenme (lteReltol = 1e-5): en büyük hata | 0 V | 2,246633e-4 V | 2,25e-4 (mutlak) | 5,00e-4 | V(1 − e^(−t/τ)) | geçti |
| yamuk kuralı yakınsama derecesi | 2 | 1,965163 | 3,48e-2 (mutlak) | 3,00e-1 | O(h²) | geçti |
| geri Euler yakınsama derecesi | 1 | 1,002671 | 2,67e-3 (mutlak) | 1,50e-1 | O(h) | geçti |
| RC boşalma: V(τ)/V0 | 0,3678794 | 0,3678162 | 1,72e-4 (göreli) | 1,00e-3 | e⁻¹ = 0,36788 | geçti |
| RC boşalma: en büyük hata | 0 V | 3,670000e-4 V | 3,67e-4 (mutlak) | 5,00e-3 | V0·e^(−t/τ) | geçti |
| RC boşalma: I(0⁺) | 0,005 A | 0,005 A | 5,00e-11 (göreli) | 1,00e-6 | V0/R | geçti |
| RC sinüs yanıtı: en büyük hata | 0 V | 5,412906e-4 V | 5,41e-4 (mutlak) | 4,00e-3 | A/(1+ω²τ²)·[sin ωt − ωτ cos ωt + ωτ e^(−t/τ)] | geçti |
| RC sinüs yanıtı: kalıcı durum genliği | 1,414214 V | 1,413878 V | 2,37e-4 (göreli) | 2,00e-3 | A/√2 (f = fc) | geçti |
| RC kare dalga: kalıcı durum tepe | 3,655293 V | 3,655819 V | 1,44e-4 (göreli) | 2,00e-3 | V/(1 + e^(−T/2τ)) | geçti |
| RC kare dalga: kalıcı durum çukur | 1,344707 V | 1,344002 V | 5,25e-4 (göreli) | 2,00e-3 | V·e^(−T/2τ)/(1 + e^(−T/2τ)) | geçti |
| RL basamak: i(τ)/i∞ | 0,6321206 | 0,6320883 | 5,10e-5 (göreli) | 1,00e-3 | 1 − e⁻¹ | geçti |
| RL basamak: en büyük akım hatası | 0 A | 7,152921e-6 A | 7,15e-6 (mutlak) | 1,00e-4 | (V/R)(1 − e^(−t/τ)) | geçti |
| RL basamak: v_L(0⁺) | 10 V | 10 V | 5,00e-11 (göreli) | 1,00e-6 | V | geçti |
| RL basamak: en büyük gerilim hatası | 0 V | 7,152921e-4 V | 7,15e-4 (mutlak) | 2,00e-2 | V·e^(−t/τ) | geçti |
| RL boşalma: en büyük hata | 0 A | 2,369088e-5 A | 2,37e-5 (mutlak) | 5,00e-4 | I0·e^(−tR/L) | geçti |
| RLC basamak: en büyük hata | 0 V | 0,01390536 V | 1,39e-2 (mutlak) | 2,00e-2 | V[1 − e^(−αt)(cos ωd t + (α/ωd) sin ωd t)] | geçti |
| RLC basamak: ilk tepe değeri | 8,646238 V | 8,647517 V | 1,48e-4 (göreli) | 3,00e-3 | V(1 + e^(−απ/ωd)) | geçti |
| RLC basamak: sönümlü salınım periyodu | 6,314839e-4 s | 6,320139e-4 s | 8,39e-4 (göreli) | 2,00e-3 | 2π/ωd | geçti |
| LC salınım: en büyük hata (20 periyot) | 0 V | 0,01018704 V | 1,02e-2 (mutlak) | 2,00e-2 | V0·cos(ω0 t) | geçti |
| LC salınım: göreli enerji sapması | 0 | 3,948450e-9 | 3,95e-9 (mutlak) | 2,00e-3 | ½CV² + ½LI² = sabit | geçti |
| yarım dalga doğrultucu: en büyük hata | 0 V | 1,670819e-10 V | 1,67e-10 (mutlak) | 1,00e-6 | Shockley + Lambert W (yarı durağan) | geçti |
| yarım dalga doğrultucu: örneklenen tepe çıkış | 9,409969 V | 9,405188 V | 5,08e-4 (göreli) | 1,00e-3 | Vp − Vf(Ip) | geçti |
| süzgeçli doğrultucu: dalgalanma / üst sınır | 0,87 | 0,8980297 | 2,80e-2 (mutlak) | 1,20e-1 | Vp(1 − e^(−T/RC)) üst sınırı; iletim açısı düzeltmesi | geçti |
| anahtarlı RC: en büyük hata | 0 V | 4,949970e-4 V | 4,95e-4 (mutlak) | 5,00e-3 | parçalı üstel çözüm | geçti |
| anahtarlı RC: kapanmadan τ sonra | 3,160603 V | 3,160777 V | 5,52e-5 (göreli) | 1,00e-3 | V(1 − e⁻¹) | geçti |
| butonlu LED: basılıyken akım | 0,01394038 A | 0,01394038 A | 2,08e-12 (göreli) | 1,00e-5 | Lambert W | geçti |
| endüktif yük: kalıcı akım | 0,1999667 A | 0,1999655 A | 5,96e-6 (göreli) | 1,00e-3 | V/(R + Ron) | geçti |
| endüktif yük: kenetleme gerilimi | 12,66856 V | 12,66855 V | 7,84e-7 (göreli) | 5,00e-3 | Vcc + Vt·ln(I/Is + 1) | geçti |

## Sayısal mantık (zamanlama)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| 74HC74 işlev tablosu: eşleşen satır | 12 satır | 12 satır | 0 (mutlak) | 0 | SN74HC74 veri sayfası işlev tablosu | geçti |
| 74HC74 saat→Q gecikmesi | 2,000000e-8 s | 2,000000e-8 s | 6,62e-24 (mutlak) | 1,00e-15 | Yapılandırılan yayılma gecikmesi (20 ns) | geçti |
| D flip-flop ikiye bölücü çıkış periyodu | 2,000000e-6 s | 2,000000e-6 s | 4,24e-22 (mutlak) | 1,00e-15 | 2 / f_saat (f_saat = 1 MHz) | geçti |
| JK flip-flop işlev tablosu: eşleşen adım | 9 adım | 9 adım | 0 (mutlak) | 0 | JK flip-flop karakteristik denklemi Q⁺ = J·Q̄ + K̄·Q | geçti |
| 4 bit sayıcı: eşleşen örnek | 29 örnek | 29 örnek | 0 (mutlak) | 0 | n mod 16 sayma dizisi; izin ve sıfırlama tanımı | geçti |
| CD4017 sayma dizisi ve elde çıkışı: eşleşen örnek | 50 örnek | 50 örnek | 0 (mutlak) | 0 | CD4017B veri sayfası zamanlama diyagramı (Q_n tek-etkin, CO = sayı < 5) | geçti |
| CD4017 saat→çıkış gecikmesi | 2,500000e-7 s | 2,500000e-7 s | 6,88e-22 (mutlak) | 1,00e-15 | Yapılandırılan yayılma gecikmesi (250 ns) | geçti |
| 74HC595 işlev denetimleri: eşleşen | 11 denetim | 11 denetim | 0 (mutlak) | 0 | SN74HC595 veri sayfası işlev tablosu ve zamanlama diyagramı | geçti |
| 74HC595 seri→paralel bayt yükleme: eşleşen bayt | 20 bayt | 20 bayt | 0 (mutlak) | 0 | MSB önce kaydırılan bayt değeri (QA = bit 0) | geçti |
| 74HC595 ortak saat hattı (tutucu bir saat geride): eşleşen | 4 denetim | 4 denetim | 0 (mutlak) | 0 | SN74HC595 veri sayfası: "the shift register always is one clock pulse ahead of the storage register" | geçti |
| Saat kaynağı ilk yükselen kenar | 8,500000e-4 s | 8,500000e-4 s | 0 (mutlak) | 1,00e-15 | gecikme + (1 − D)·T = 100 µs + 750 µs | geçti |
| Saat kaynağı periyodu | 0,001 s | 0,001 s | 0 (mutlak) | 1,00e-15 | T = 1 / f (f = 1 kHz) | geçti |
| Saat kaynağı görev oranı | 0,25 | 0,25 | 2,22e-16 (mutlak) | 1,00e-12 | Yapılandırılan görev oranı | geçti |

## Karma sinyal

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| 74HC04 yüksek çıkış gerilimi (1 kΩ yük) | 4,761905 V | 4,761905 V | 0 (göreli) | 1,00e-9 | Thévenin bölücü: VCC·RL/(RL + R_çıkış) | geçti |
| 74HC04 yüksek çıkışta besleme bacağı akımı | 0,004761905 A | 0,004761905 A | 1,82e-16 (göreli) | 1,00e-9 | VCC/(RL + R_çıkış); sürücü akımı VCC bacağından akar | geçti |
| 74HC04 yüksek çıkışta çıkış bacağı akımı | -0,004761905 A | -0,004761905 A | 1,82e-16 (göreli) | 1,00e-9 | −VCC/(RL + R_çıkış) (bileşenden dışarı) | geçti |
| 74HC04 çıkış sürücüsünde harcanan güç | 0,001133787 W | 0,001133787 W | 1,91e-16 (göreli) | 1,00e-9 | I²·R_çıkış | geçti |
| 74HC04 alçak çıkış gerilimi (1 kΩ çekme yükü) | 0,2380952 V | 0,2380952 V | 0 (göreli) | 1,00e-9 | Thévenin bölücü: VCC·R_çıkış/(RL + R_çıkış) | geçti |
| 74HC04 alçak çıkışta toprak bacağı akımı | -0,004761905 A | -0,004761905 A | 1,82e-16 (göreli) | 1,00e-9 | −VCC/(RL + R_çıkış) (bileşenden toprağa) | geçti |
| Altı eviricili zincir çıkışı (R_çıkış = 200 Ω, 1,8 kΩ yük) | 4,5 V | 4,5 V | 0 (göreli) | 1,00e-9 | VCC·RL/(RL + R_çıkış), çıkış = giriş (H) | geçti |
| 74HC04 yükselen giriş eşiği (VCC = 5 V) | 3,5 V | 3,5 V | 0 (mutlak) | 1,01e-2 | VIH = 0,7·VCC (tarama adımı 10 mV) | geçti |
| 74HC04 düşen giriş eşiği (VCC = 5 V) | 1,5 V | 1,5 V | 0 (mutlak) | 1,01e-2 | VIL = 0,3·VCC (tarama adımı 10 mV) | geçti |
| 74HC04 yükselen giriş eşiği (VCC = 3,3 V) | 2,31 V | 2,31 V | 4,44e-16 (mutlak) | 6,67e-3 | VIH = 0,7·VCC | geçti |
| Eşik geçişi konumlama: çıkış düşen kenarı (giriş 3,5 V eşiğini 0,7 ms anında geçer) | 7,000130e-4 s | 7,000130e-4 s | 1,08e-19 (mutlak) | 5,00e-11 | t(VIH) + t_pd + t_r/2 = 0,7 ms + 10 ns + 3 ns | geçti |
| Eşik geçişi konumlama: çıkış yükselen kenarı (giriş 1,5 V eşiğini 2,7 ms anında geçer) | 0,002700013 s | 0,002700013 s | 4,34e-19 (mutlak) | 5,00e-11 | t(VIL) + t_pd + t_r/2 = 2,7 ms + 10 ns + 3 ns | geçti |
| Saat sürümlü RC: v_C(kenar + t_r/2 + 1τ) | 3,160603 V | 3,159982 V | 1,96e-4 (göreli) | 2,00e-3 | VCC·(1 − e^(−t/τ)), τ = (R + R_çıkış)·C, rampa t_r/2 gecikmeye eşdeğer | geçti |
| Saat sürümlü RC: v_C(kenar + t_r/2 + 2τ) | 4,323324 V | 4,323585 V | 6,04e-5 (göreli) | 2,00e-3 | VCC·(1 − e^(−t/τ)), τ = (R + R_çıkış)·C, rampa t_r/2 gecikmeye eşdeğer | geçti |
| Saat sürümlü RC: v_C(kenar + t_r/2 + 3τ) | 4,751065 V | 4,751357 V | 6,16e-5 (göreli) | 2,00e-3 | VCC·(1 − e^(−t/τ)), τ = (R + R_çıkış)·C, rampa t_r/2 gecikmeye eşdeğer | geçti |
| Karma sinyal evirici zinciri toplam gecikmesi | 5,456000e-7 s | 5,456000e-7 s | 0 (mutlak) | 2,00e-11 | 3·(0,7·t_r + t_pd) + t_r/2 = 45,6 ns (kenardan sonra) | geçti |
| Zamanlanmış mantık girişi: çıkışın yarı seviyeye ulaşma anı | 0,001000003 s | 0,001000003 s | 0 (mutlak) | 2,00e-11 | t_olay + t_r/2 | geçti |
| Izgara dışı anda değişen mantık girişi: RC boşalması, olaydan 100 µs sonra | 1,84881 V | 1,849606 V | 4,30e-4 (göreli) | 2,00e-3 | VCC·e^(−(t − t_olay − t_pd − t_r/2)/τ), τ = (RL + R_çıkış)·C | geçti |
| 74HC595 etkin alçak çıkış (10 kΩ çekme direnci) | 0,02487562 V | 0,02487562 V | 0 (göreli) | 1,00e-9 | VCC·R_çıkış/(R_çekme + R_çıkış) | geçti |
| 74HC595 yüksek empedans çıkış (10 kΩ çekme direnci) | 5 V | 5 V | 2,50e-8 (mutlak) | 1,00e-6 | Sürücü devre dışı: hat çekme direnciyle VCC | geçti |
| Karma 74HC74 ikiye bölücü: Q periyodu | 2,000000e-4 s | 2,000000e-4 s | 2,71e-20 (mutlak) | 1,00e-10 | 2 / f_saat (f_saat = 10 kHz) | geçti |
| Karma 74HC74: saat kenarından Q olayına gecikme | 5,002420e-5 s | 5,002420e-5 s | 6,78e-21 (mutlak) | 2,00e-11 | t_kenar + 0,7·t_r + t_pd(74HC74 = 20 ns) | geçti |
| Kendini sıfırlayan CD4017: DC’de Q0 çıkış gerilimi (10 kΩ yük) | 4,807692 V | 4,807692 V | 1,85e-16 (göreli) | 1,00e-9 | VDD·RL/(RL + R_çıkış), R_çıkış = 400 Ω (CD4000) | geçti |
| Kendini sıfırlayan CD4017 (operating-point): Q0 periyodu | 0,005 s | 0,005 s | 8,67e-19 (mutlak) | 1,00e-8 | 5 / f_saat (Q5 → RST: sayıcı 0–4 arasında döner) | geçti |
| Kendini sıfırlayan CD4017 (initial-conditions): Q0 periyodu | 0,005 s | 0,005 s | 8,67e-19 (mutlak) | 1,00e-8 | 5 / f_saat (Q5 → RST: sayıcı 0–4 arasında döner) | geçti |
| 74HC74 ikiye bölücü (başlangıç koşullarından): Q periyodu | 0,002 s | 0,002 s | 0 (mutlak) | 1,00e-8 | 2 / f_saat (f_saat = 1 kHz) | geçti |

## Tümdevre modelleri (işlemsel yükselteçler, karşılaştırıcı, NE555)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Evirmeyen yükselteç çıkışı (kazanç 11, V_g = 0,5 V) | 5,499391 V | 5,499391 V | 3,23e-16 (göreli) | 1,00e-7 | V_ç = A₀·V_g / (1 + R_ç/(R₁+R₂) + A₀·β) | geçti |
| Evirmeyen yükselteç: ideal kazançtan sapma | 5,5 V | 5,499391 V | 1,11e-4 (göreli) | 2,00e-4 | İdeal işlemsel yükselteç: V_g·(1 + R₂/R₁) | geçti |
| Eviren yükselteç çıkışı (kazanç −4,7) | -4,699728 V | -4,699728 V | 1,89e-16 (göreli) | 1,00e-7 | Sonlu kazanç ve çıkış dirençli iki düğümlü kapalı biçimli çözüm | geçti |
| Evirmeyen yükselteç alçak frekans kazancı | 10,99878 | 10,99878 | 6,13e-11 (göreli) | 1,00e-6 | A₀/(k + A₀·β), k = 1 + R_ç/(R₁+R₂) | geçti |
| Kapalı çevrim kesim frekansında \|H\|/\|H(0)\| | 0,7071068 | 0,7071068 | 6,13e-11 (göreli) | 1,00e-6 | Tek kutuplu yanıt: 1/√2 (f_c = 90,3 kHz) | geçti |
| Kapalı çevrim kesim frekansında faz | -45 ° | -45 ° | 0 (mutlak) | 1,00e-3 | Tek kutuplu yanıt: −45° | geçti |
| LM741 pozitif doyma gerilimi (±15 V besleme, 11 kΩ yük) | 13,90519 V | 13,90635 V | 1,16e-3 (mutlak) | 3,00e-3 | (V+ − 1 V) / (1 + R_ç/R_yük); yumuşak kıskaç payı ≈ 1 mV | geçti |
| LM741 V+ bacağı akımı (durgun + çıkış) | 0,002964214 A | 0,002964214 A | 6,67e-8 (göreli) | 2,00e-3 | I_q·tanh(V_s/1 V) + I_çıkış | geçti |
| LM741 dönüş hızı (gerilim izleyici, 10 V basamak) | 500000 V/s | 496119,2 V/s | 7,76e-3 (göreli) | 2,00e-2 | Ön ayar dönüş hızı 0,5 V/µs (SR = I_maks/C₁) | geçti |
| LM358 pozitif doyma (5 V tek besleme, 11 kΩ yük) | 3,468468 V | 3,468842 V | 3,74e-4 (mutlak) | 3,00e-3 | (V+ − 1,5 V) / (1 + R_ç/R_yük) | geçti |
| LM358 doğrusal bölge (kazanç 11, V_g = 0,2 V) | 2,200031 V | 2,200031 V | 8,32e-12 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_g) / (1 + R_ç/(R₁+R₂) + A₀·β) | geçti |
| LM393 yüksek çıkış (10 kΩ çekme direnci) | 5 V | 5 V | 6,05e-8 (mutlak) | 1,00e-5 | Açık toplayıcı kesimde: V_çekme | geçti |
| LM393 alçak çıkış (10 kΩ çekme direnci) | 0,02982107 V | 0,02983061 V | 3,20e-4 (göreli) | 2,00e-3 | V_çekme·R_doyma/(R_çekme + R_doyma), R_doyma = 60 Ω | geçti |
| LM393 çıkış kare dalgası: yüksek süre | 5,000000e-4 s | 4,996899e-4 s | 3,10e-7 (mutlak) | 5,00e-6 | Sinüsün eşik üstünde kaldığı yarı periyot (1 kHz); karşılaştırıcı yanıt süresi mertebesinde sapma | geçti |
| LM358 gerilim izleyici (V_g = 0.5 V, doğrudan Newton) | 0,5000399 V | 0,5000399 V | 1,86e-11 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_g) / (1 + R_ç/R_y + A₀) | geçti |
| LM358 gerilim izleyici (V_g = 2 V, doğrudan Newton) | 2,000025 V | 2,000025 V | 2,81e-13 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_g) / (1 + R_ç/R_y + A₀) | geçti |
| LM358 gerilim izleyici (V_g = 6 V, doğrudan Newton) | 5,999984 V | 5,999984 V | 7,59e-12 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_g) / (1 + R_ç/R_y + A₀) | geçti |
| LM358 gerilim izleyici doymada (V_g = 8,9 V) | 7,425743 V | 7,426108 V | 3,65e-4 (mutlak) | 3,00e-3 | (V+ − 1,5 V) / (1 + R_ç/R_y) | geçti |
| LM358 akım sınırında çıkış gerilimi (10 Ω yük) | 0,3779006 V | 0,3779046 V | 1,06e-5 (göreli) | 2,00e-3 | V_int − I·R_y = (I_s/g_ç)·artanh(I/I_s), V_int = V+ − 1,5 V; ikiye bölme | geçti |
| LM741 eviren yükselteç (kazanç −10, V_g = -1 V, doğrudan Newton) | 9,999446 V | 9,999446 V | 2,28e-10 (göreli) | 1,00e-6 | Sonlu kazanç ve çıkış dirençli iki düğümlü kapalı biçimli çözüm | geçti |
| LM741 eviren yükselteç (kazanç −10, V_g = 0.2 V, doğrudan Newton) | -1,999889 V | -1,999889 V | 9,10e-12 (göreli) | 1,00e-6 | Sonlu kazanç ve çıkış dirençli iki düğümlü kapalı biçimli çözüm | geçti |
| LM393 alçak çıkış (V₊ = 1 V, doğrudan Newton) | 0,02982107 V | 0,02983061 V | 3,20e-4 (göreli) | 2,00e-3 | V_çekme·R_doyma/(R_çekme + R_doyma) | geçti |
| LM393 alçak çıkış (V₊ = 2.4 V, doğrudan Newton) | 0,02982107 V | 0,02983061 V | 3,20e-4 (göreli) | 2,00e-3 | V_çekme·R_doyma/(R_çekme + R_doyma) | geçti |
| LM393 Schmitt yüksek çıkış (V_g = 4,5 V) | 4,958333 V | 4,958333 V | 1,11e-8 (göreli) | 1,00e-4 | V_ç = V_çekme − R_P·(V_çekme − V_g)/(R_P + R_F + R_I) | geçti |
| LM35 (25 °C) → LM358 evirmeyen yükselteç (kazanç 4,9) | 1,22516 V | 1,22516 V | 2,05e-11 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_sensör) / (1 + R_ç/(R₁+R₂) + A₀·β) | geçti |
| LM35 (80 °C) → LM358 evirmeyen yükselteç (kazanç 4,9) | 3,920028 V | 3,920028 V | 9,90e-14 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_sensör) / (1 + R_ç/(R₁+R₂) + A₀·β) | geçti |
| TMP36 (25 °C) → LM358 evirmeyen yükselteç (kazanç 4,9) | 3,67504 V | 3,67504 V | 1,08e-14 (göreli) | 1,00e-6 | V_ç = (V_orta + A₀·V_sensör) / (1 + R_ç/(R₁+R₂) + A₀·β) | geçti |
| NE555 kararsız: yüksek süre | 7,624619e-4 s | 7,623082e-4 s | 2,02e-4 (göreli) | 1,00e-3 | (R_A + R_B)·C·ln 2 | geçti |
| NE555 kararsız: alçak süre | 7,090387e-4 s | 7,087234e-4 s | 4,45e-4 (göreli) | 1,00e-3 | (R_B + R_A∥R_on)·C·ln((⅔V − V_th)/(⅓V − V_th)), R_on = 10 Ω | geçti |
| NE555 kararsız: frekans (ders kitabı formülü) | 685,7143 Hz | 679,7951 Hz | 8,63e-3 (göreli) | 2,00e-2 | f ≈ 1,44/((R_A + 2·R_B)·C) (ideal boşaltma varsayımı; fark boşaltma direncinden) | geçti |
| NE555 kondansatör alt eşiği | 1,666667 V | 1,666521 V | 1,45e-4 (mutlak) | 5,00e-3 | ⅓·VCC | geçti |
| NE555 kondansatör üst eşiği | 3,333333 V | 3,333334 V | 3,20e-7 (mutlak) | 5,00e-3 | ⅔·VCC | geçti |
| NE555 tek atımlı darbe genişliği | 0,001097613 s | 0,001097519 s | 8,51e-5 (göreli) | 1,00e-3 | R·C·ln((VCC − V_başlangıç)/(VCC/3)) ≈ 1,1·R·C | geçti |

## Sensör modelleri

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Fotodirenç bölücü çıkışı (10 lx) | 2,5 V | 2,5 V | 0 (göreli) | 1,00e-9 | R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ) | geçti |
| Fotodirenç bölücü çıkışı (100 lx) | 0,8316877 V | 0,8316877 V | 0 (göreli) | 1,00e-9 | R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ) | geçti |
| Fotodirenç bölücü çıkışı (1000 lx) | 0,1914325 V | 0,1914325 V | 1,45e-16 (göreli) | 1,00e-9 | R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ) | geçti |
| Fotodirenç bölücü çıkışı (0 lx) | 4,950495 V | 4,950495 V | 0 (göreli) | 1,00e-9 | R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ) | geçti |
| Fotodirenç bölücü çıkışı (10000000 lx) | 0,04950495 V | 0,04950495 V | 0 (göreli) | 1,00e-9 | R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ) | geçti |
| Termistör bölücü çıkışı (-10 °C) | 4,267353 V | 4,267353 V | 2,08e-16 (göreli) | 1,00e-9 | R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K | geçti |
| Termistör bölücü çıkışı (0 °C) | 3,853753 V | 3,853753 V | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K | geçti |
| Termistör bölücü çıkışı (25 °C) | 2,5 V | 2,5 V | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K | geçti |
| Termistör bölücü çıkışı (50 °C) | 1,320332 V | 1,320332 V | 1,68e-16 (göreli) | 1,00e-9 | R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K | geçti |
| Termistör bölücü çıkışı (100 °C) | 0,3260194 V | 0,3260194 V | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K | geçti |
| LM35 çıkışı (2 °C, 10 kΩ yük) | 0,019998 V | 0,019998 V | 0 (göreli) | 1,00e-9 | 10 mV/°C · T · R_yük/(R_yük + 1 Ω) | geçti |
| LM35 çıkışı (25 °C, 10 kΩ yük) | 0,249975 V | 0,249975 V | 0 (göreli) | 1,00e-9 | 10 mV/°C · T · R_yük/(R_yük + 1 Ω) | geçti |
| LM35 çıkışı (37.5 °C, 10 kΩ yük) | 0,3749625 V | 0,3749625 V | 0 (göreli) | 1,00e-9 | 10 mV/°C · T · R_yük/(R_yük + 1 Ω) | geçti |
| LM35 çıkışı (100 °C, 10 kΩ yük) | 0,9999 V | 0,9999 V | 0 (göreli) | 1,00e-9 | 10 mV/°C · T · R_yük/(R_yük + 1 Ω) | geçti |
| LM35 besleme akımı (durgun + yük) | 9,749080e-5 A | 9,749080e-5 A | 6,38e-14 (göreli) | 1,00e-6 | I_q·tanh(V_s/1 V) + V_ç/R_yük | geçti |
| TMP36 çıkışı (ortam 25 °C) | 0,75 V | 0,75 V | 0 (göreli) | 1,00e-9 | 0,5 V + 10 mV/°C · T | geçti |
| TMP36 çıkışı (−20 °C) | 0,3 V | 0,3 V | 0 (göreli) | 1,00e-9 | 0,5 V + 10 mV/°C · T | geçti |

## Çıkış bileşenleri (motor, röle, gösterge, sürücü)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| DC motor kararlı hız | 1007,634 rad/s | 1007,634 rad/s | 1,13e-16 (göreli) | 1,00e-9 | ω = k·V/(R·b + k²) | geçti |
| DC motor kararlı akım | 0,09160305 A | 0,09160305 A | 4,54e-16 (göreli) | 1,00e-9 | i = b·ω/k | geçti |
| DC motor akımı i(0.01 s) | 1,167066 A | 1,167078 A | 9,90e-6 (göreli) | 2,00e-3 | İkinci derece (R–L, J–b) sistemin özdeğer çözümü | geçti |
| DC motor akımı i(0.1 s) | 0,8922333 A | 0,892261 A | 3,10e-5 (göreli) | 2,00e-3 | İkinci derece (R–L, J–b) sistemin özdeğer çözümü | geçti |
| DC motor akımı i(0.3 s) | 0,5071538 A | 0,5071989 A | 8,90e-5 (göreli) | 2,00e-3 | İkinci derece (R–L, J–b) sistemin özdeğer çözümü | geçti |
| DC motor akımı i(1 s) | 0,1334628 A | 0,1334393 A | 1,76e-4 (göreli) | 2,00e-3 | İkinci derece (R–L, J–b) sistemin özdeğer çözümü | geçti |
| DC motor hızı ω(1,5 s) | 1000,258 rad/s | 1000,265 rad/s | 7,18e-6 (göreli) | 2,00e-3 | İkinci derece sistemin özdeğer çözümü | geçti |
| DC motor yük altında hız (T = 2 mN·m) | 702,2901 rad/s | 702,2901 rad/s | 1,62e-16 (göreli) | 1,00e-9 | ω = (k·V/R − T)/(b + k²/R) | geçti |
| DC motor yük altında akım (T = 2 mN·m) | 0,4274809 A | 0,4274809 A | 2,60e-16 (göreli) | 1,00e-9 | i = (b·ω + T)/k | geçti |
| DC motor boşta akımı (yalnız sabit sürtünme, 3 V) | 0,09090909 A | 0,09090909 A | 0 (göreli) | 1,00e-9 | I₀ = T_s/k_t | geçti |
| DC motor boşta hızı (yalnız sabit sürtünme, 3 V) | 462,8099 rad/s | 462,8099 rad/s | 0 (göreli) | 1,00e-9 | ω = (V − I₀·R)/k_e | geçti |
| DC motor boşta akımı (yalnız sabit sürtünme, 6 V) | 0,09090909 A | 0,09090909 A | 9,16e-16 (göreli) | 1,00e-9 | I₀ = T_s/k_t | geçti |
| DC motor boşta hızı (yalnız sabit sürtünme, 6 V) | 1008,264 rad/s | 1008,264 rad/s | 2,26e-16 (göreli) | 1,00e-9 | ω = (V − I₀·R)/k_e | geçti |
| DC motor boşta akımı (yalnız sabit sürtünme, -6 V) | -0,09090909 A | -0,09090909 A | 9,16e-16 (göreli) | 1,00e-9 | I₀ = T_s/k_t | geçti |
| DC motor boşta hızı (yalnız sabit sürtünme, -6 V) | -1008,264 rad/s | -1008,264 rad/s | 2,26e-16 (göreli) | 1,00e-9 | ω = (V − I₀·R)/k_e | geçti |
| DC motor kilitli rotor akımı (6 V) | 1,199129 A | 1,199129 A | 0 (göreli) | 1,00e-9 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme); i = (V − k·ω)/R ≈ V/R | geçti |
| DC motor kilitli rotor akımı (-6 V) | -1,199129 A | -1,199129 A | 0 (göreli) | 1,00e-9 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme); i = (V − k·ω)/R ≈ V/R | geçti |
| DC motor kilitli rotor akımı (1 V) | 0,1998786 A | 0,1998786 A | 0 (göreli) | 1,00e-9 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme); i = (V − k·ω)/R ≈ V/R | geçti |
| DC motor yük altında gerilim taraması: akım (6.0 V) | 0,5954198 A | 0,5954198 A | 1,86e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (5.5 V) | 0,5877863 A | 0,5877863 A | 1,89e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (5.0 V) | 0,5801527 A | 0,5801527 A | 1,91e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (4.5 V) | 0,5725191 A | 0,5725191 A | 1,94e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (4.0 V) | 0,5648855 A | 0,5648855 A | 0 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (3.5 V) | 0,5572519 A | 0,5572519 A | 1,99e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (3.0 V) | 0,5496183 A | 0,5496183 A | 0 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (2.5 V) | 0,4982983 A | 0,4982983 A | 3,34e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (2.0 V) | 0,3989753 A | 0,3989753 A | 0 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (1.5 V) | 0,2993219 A | 0,2993219 A | 0 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (1.0 V) | 0,199578 A | 0,199578 A | 0 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor yük altında gerilim taraması: akım (0.5 V) | 0,09979649 A | 0,09979649 A | 1,39e-16 (göreli) | 1,00e-6 | k·(V − k·ω)/R = b·ω + T·tanh(ω) (ikiye bölme) | geçti |
| DC motor (sabit sürtünmeli) kalkış akımı i(0.05 s) | 1,059846 A | 1,059984 A | 1,30e-4 (göreli) | 3,00e-3 | Runge–Kutta 4 (bağımsız sayısal çözüm) | geçti |
| DC motor (sabit sürtünmeli) kalkış akımı i(0.3 s) | 0,6121119 A | 0,6121365 A | 4,01e-5 (göreli) | 3,00e-3 | Runge–Kutta 4 (bağımsız sayısal çözüm) | geçti |
| DC motor (sabit sürtünmeli) kalkış akımı i(1 s) | 0,2950574 A | 0,2950476 A | 3,33e-5 (göreli) | 3,00e-3 | Runge–Kutta 4 (bağımsız sayısal çözüm) | geçti |
| DC motor (sabit sürtünmeli) hızı ω(1,2 s) | 838,226 rad/s | 838,2344 rad/s | 9,97e-6 (göreli) | 3,00e-3 | Runge–Kutta 4 (bağımsız sayısal çözüm) | geçti |
| Buzzer anma akımı (5 V) | 0,03 A | 0,03 A | 1,16e-16 (göreli) | 1,00e-12 | V/R, R = V_anma/I_anma | geçti |
| Röle çekili: yük akımı | 0,09995835 A | 0,09995835 A | 0 (göreli) | 1,00e-9 | 12 V/(120 Ω + 50 mΩ kontak) | geçti |
| Röle bobin akımı | 0,07142857 A | 0,07142857 A | 0 (göreli) | 1,00e-9 | V/R_bobin | geçti |
| Röle çekme gerilimi (artan tarama) | 3,75 V | 3,75 V | 0 (mutlak) | 1,01e-2 | Yapılandırılan çekme gerilimi (10 mV adım) | geçti |
| Röle bırakma gerilimi (azalan tarama) | 0,5 V | 0,5 V | 0 (mutlak) | 1,01e-2 | Yapılandırılan bırakma gerilimi (10 mV adım) | geçti |
| Röle kontak kapanma anı | 0,00199071 s | 0,001990905 s | 1,94e-7 (mutlak) | 2,00e-6 | t₀ + (L/R)·ln(1/(1 − I_çekme·R/V)) | geçti |
| Röle bobin akımı i(t₀ + τ) | 0,04515147 A | 0,04512634 A | 5,57e-4 (göreli) | 2,00e-3 | (V/R)·(1 − e⁻¹) | geçti |
| Röle kontak akımının en büyük kayıtlı değeri (çekme ve bırakma anları dahil) | 0,09995835 A | 0,09995835 A | 3,65e-13 (göreli) | 1,00e-6 | 12 V/(120 Ω + 50 mΩ kontak) | geçti |
| Röle gecikmeli kapanma anı | 0,00300075 s | 0,00300155 s | 8,00e-7 (mutlak) | 1,00e-6 | t(I = I_çekme) + operateTime | geçti |
| Yedi parçalı gösterge parça akımı | 0,02 A | 0,02 A | 1,47e-12 (göreli) | 1,00e-6 | Anma noktası: V_s = V_f + I_f·R (I_f = 20 mA) | geçti |
| ULN2003A yük akımı (100 Ω, 12 V) | 0,1120947 A | 0,1120947 A | 4,09e-15 (göreli) | 1,00e-6 | (V_s − V_CE(sat))/R_yük (ölçülen doyma gerilimiyle KCL tutarlılığı) | geçti |

## Sanal laboratuvar cihazları

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Multimetre DC gerilim (1 MΩ/1 MΩ bölücü, 10 MΩ giriş) | 4,761905 V | 4,761905 V | 1,87e-16 (göreli) | 1,00e-9 | 10 V · (R₂∥R_giriş)/(R₁ + R₂∥R_giriş) = 4,7619 V (ideal 5 V değil) | geçti |
| Multimetre DC akım (0,1 Ω şönt) | 0,002499938 A | 0,002499938 A | 7,66e-12 (göreli) | 1,00e-9 | V/(R₁ + R₂ + R_şönt) | geçti |
| Multimetre direnç (1 kΩ ∥ (2 kΩ + 2 kΩ)) | 800 Ω | 800 Ω | 2,56e-15 (göreli) | 1,00e-9 | R₁ ∥ (R₂ + R₃) | geçti |
| Multimetre diyot testi ileri gerilimi (3 V / 3 kΩ test kaynağı) | 0,6445392 V | 0,6445392 V | 3,24e-11 (göreli) | 1,00e-6 | Shockley diyodu + seri direnç: Lambert W analitik çözümü | geçti |
| Multimetre AC gerilim (2 V tepe sinüs + 1 V DC) | 1,414214 V | 1,414184 V | 2,06e-5 (göreli) | 1,00e-3 | A/√2 (DC bileşen hariç) | geçti |
| Multimetre AC akım (1 kΩ yük) | 0,001414072 A | 0,001414043 A | 2,06e-5 (göreli) | 1,00e-3 | (A/√2)/(R + R_şönt) | geçti |
| Osiloskop frekans (1 kHz sinüs) | 1000 Hz | 1000 Hz | 2,27e-16 (göreli) | 1,00e-4 | Kaynak frekansı | geçti |
| Osiloskop tepeden tepeye (2 V tepe) | 4 V | 3,999997 V | 8,70e-7 (göreli) | 1,00e-3 | 2·A | geçti |
| Osiloskop tepe değeri | 2,5 V | 2,499998 V | 6,96e-7 (göreli) | 1,00e-3 | ofset + A | geçti |
| Osiloskop RMS (2 V tepe + 0,5 V DC) | 1,5 V | 1,499891 V | 7,24e-5 (göreli) | 1,00e-4 | √(V_dc² + A²/2) | geçti |
| Osiloskop ortalama | 0,5 V | 0,5 V | 7,77e-16 (mutlak) | 1,00e-4 | DC ofset | geçti |
| Osiloskop görev oranı (2 kHz kare, %25) | 0,25 | 0,25 | 2,22e-16 (mutlak) | 1,00e-3 | Kaynak görev oranı | geçti |
| Osiloskop frekans (2 kHz kare) | 2000 Hz | 2000 Hz | 0 (göreli) | 1,00e-4 | Kaynak frekansı | geçti |
| Osiloskop kare dalga RMS | 1 V | 0,9998667 V | 1,33e-4 (göreli) | 2,00e-3 | √(D·V_yüksek²), V_alçak = 0 | geçti |
| Osiloskop yükselen kenar tetik anı | 0,001083333 s | 0,001083344 s | 1,06e-8 (mutlak) | 2,00e-8 | asin((L − ofset)/A)/(2πf) + T | geçti |
| Osiloskop düşen kenar tetik anı | 4,166667e-4 s | 4,166574e-4 s | 9,26e-9 (mutlak) | 2,00e-8 | T/2 − asin((L − ofset)/A)/(2πf) | geçti |
| Osiloskop imleç gerilim farkı (tepe → çukur, AC bağlaşım) | -4 V | -3,999921 V | 1,99e-5 (göreli) | 1,00e-3 | −2·A | geçti |
| Fonksiyon üreteci (sine): en büyük sapma (50 Ω çıkış, 150 Ω yük) | 0 V | 2,220446e-16 V | 2,22e-16 (mutlak) | 1,00e-9 | Yüksüz dalga biçimi · R_yük/(R_yük + 50 Ω) | geçti |
| Fonksiyon üreteci (triangle): en büyük sapma (50 Ω çıkış, 150 Ω yük) | 0 V | 2,220446e-16 V | 2,22e-16 (mutlak) | 1,00e-9 | Yüksüz dalga biçimi · R_yük/(R_yük + 50 Ω) | geçti |
| Fonksiyon üreteci (square): en büyük sapma (50 Ω çıkış, 150 Ω yük) | 0 V | 2,220446e-16 V | 2,22e-16 (mutlak) | 1,00e-9 | Yüksüz dalga biçimi · R_yük/(R_yük + 50 Ω) | geçti |
| Fonksiyon üreteci (pulse): en büyük sapma (50 Ω çıkış, 150 Ω yük) | 0 V | 4,440892e-16 V | 4,44e-16 (mutlak) | 1,00e-9 | Yüksüz dalga biçimi · R_yük/(R_yük + 50 Ω) | geçti |
| Güç kaynağı CV: çıkış gerilimi | 5 V | 5 V | 0 (göreli) | 1,00e-8 | V_ayar (I < I_sınır) | geçti |
| Güç kaynağı CV: çıkış akımı | 0,05 A | 0,05 A | 1,39e-16 (göreli) | 1,00e-8 | V_ayar/R | geçti |
| Güç kaynağı CC: çıkış akımı | 0,1 A | 0,1 A | 0 (göreli) | 1,00e-8 | I_sınır (V < V_ayar) | geçti |
| Güç kaynağı CC: çıkış gerilimi | 1 V | 1 V | 0 (göreli) | 1,00e-8 | I_sınır·R | geçti |
| Güç kaynağı CC ile LED: uç gerilimi | 2 V | 2 V | 2,36e-12 (göreli) | 1,00e-6 | LED anma noktası (V_f = 2,0 V @ 20 mA) | geçti |
| Mantık analizörü tetik anı (q1 yükselen kenar) | 5,760000e-6 s | 5,760000e-6 s | 0 (mutlak) | 1,00e-15 | 6. saat kenarı + t_pd | geçti |
| Mantık analizörü saat frekansı | 1,000000e+6 Hz | 1,000000e+6 Hz | 0 (göreli) | 1,00e-12 | Saat kaynağı frekansı | geçti |
| Mantık analizörü en kısa yüksek darbe (görev oranı %25) | 2,500000e-7 s | 2,500000e-7 s | 6,88e-22 (mutlak) | 1,00e-15 | D·T | geçti |
| Mantık analizörü q0 periyodu | 2,000000e-6 s | 2,000000e-6 s | 0 (mutlak) | 1,00e-15 | 2·T_saat | geçti |

## SPICE içe aktarma / üretme

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| SPICE .op gerilim bölücü | 7,5 V | 7,5 V | 0 (göreli) | 1,00e-12 | V·R₂/(R₁+R₂) | geçti |
| SPICE akım kaynağı yönü (I1 0 n1 1m) | 2 V | 2 V | 0 (göreli) | 1,00e-12 | Akım n− düğümüne girer: +I·R | geçti |
| SPICE .op diyot gerilimi | 0,8037506 V | 0,8037506 V | 2,81e-12 (göreli) | 1,00e-8 | Lambert W analitik çözümü | geçti |
| SPICE .ac RC \|H(fc)\| | 0,7071068 | 0,7071068 | 1,57e-16 (göreli) | 1,00e-9 | 1/√2 | geçti |
| SPICE .ac RC faz(fc) | -45 ° | -45 ° | 7,11e-15 (mutlak) | 1,00e-6 | −45° | geçti |
| SPICE .tran RC v(τ) | 3,160603 V | 3,158761 V | 5,83e-4 (göreli) | 1,00e-3 | V·(1 − e⁻¹) | geçti |
| SPICE iç içe alt devre çıkışı | 1,6 V | 1,6 V | 1,39e-16 (göreli) | 1,00e-12 | Yüklü iki bölücünün analitik çözümü | geçti |
| SPICE kontrollü kaynak düğümü "e" | 6 V | 6 V | 0 (göreli) | 1,00e-9 | E: kazanç·V(a) | geçti |
| SPICE kontrollü kaynak düğümü "g" | 2 V | 2 V | 0 (göreli) | 1,00e-9 | G: g_m·V(a)·R (akım n− düğümüne girer) | geçti |
| SPICE kontrollü kaynak düğümü "f" | 2 V | 2 V | 0 (göreli) | 1,00e-9 | F: 2·I(VS)·R, I(VS) = 1 mA | geçti |
| SPICE kontrollü kaynak düğümü "h" | 5 V | 5 V | 0 (göreli) | 1,00e-9 | H: r·I(VS) | geçti |
| SPICE NMOS düzey 1 savak gerilimi | 9,2 V | 9,2 V | 2,00e-9 (göreli) | 1,00e-6 | I_D = (KP/2)(W/L)(V_GS − V_TO)² | geçti |
| SPICE PMOS düzey 1 savak gerilimi | 0,3125 V | 0,3125 V | 6,20e-8 (göreli) | 1,00e-6 | I_D = (KP/2)(W/L)(V_SG − \|V_TO\|)² | geçti |
| Netlist gidiş–dönüş: en büyük düğüm gerilimi farkı (BJT + diyot + MOSFET devresi) | 0 V | 2,976371e-9 V | 2,98e-9 (mutlak) | 1,00e-7 | Aynı devrenin doğrudan çözümü (üret → ayrıştır → içe aktar → çöz) | geçti |

## Bağımsız benzetici karşılaştırması (ngspice 45.2, WebAssembly)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Direnç ağı (Wheatstone köprüsü): V(a) | 6,725262 V | 6,725262 V | 1,32e-16 (göreli) | 1,00e-9 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| Direnç ağı (Wheatstone köprüsü): V(b) | 4,54726 V | 4,54726 V | 1,95e-16 (göreli) | 1,00e-9 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 1N4148 ileri kutuplama (seri dirençli): V(a) | 0,6693885 V | 0,6693888 V | 3,34e-7 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| Ters kırılma (BV = 5,1 V) gerilim düzenleyici: V(z) | 5,164261 V | 5,164261 V | 4,19e-9 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N2222 ortak yayıcılı kutuplama (gerilim bölücü): V(base) | 1,994497 V | 1,994497 V | 9,41e-9 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N2222 ortak yayıcılı kutuplama (gerilim bölücü): V(coll) | 5,858544 V | 5,858545 V | 1,66e-7 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N2222 ortak yayıcılı kutuplama (gerilim bölücü): V(emit) | 1,318352 V | 1,318352 V | 1,57e-7 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N3906 (PNP) doymuş anahtar: V(base) | 4,267472 V | 4,267472 V | 5,82e-8 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N3906 (PNP) doymuş anahtar: V(coll) | 4,915091 V | 4,915091 V | 4,63e-9 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N7000 (NMOS) anahtar ve BS250 (PMOS) yüksek taraf anahtarı: V(gate) | 2,940594 V | 2,940594 V | 2,04e-14 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N7000 (NMOS) anahtar ve BS250 (PMOS) yüksek taraf anahtarı: V(drain) | 0,09516494 V | 0,09516494 V | 1,23e-12 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| 2N7000 (NMOS) anahtar ve BS250 (PMOS) yüksek taraf anahtarı: V(pdrain) | 8,636212 V | 8,636212 V | 2,22e-14 (göreli) | 1,00e-6 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| Yarım dalga doğrultucu v_çıkış(5 ms) | 9,334243 V | 9,33423 V | 1,21e-5 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(12 ms) | 8,754057 V | 8,754058 V | 1,04e-6 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(20 ms) | 8,081011 V | 8,081012 V | 9,64e-7 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(25.5 ms) | 9,340228 V | 9,340225 V | 2,47e-6 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(40 ms) | 8,081011 V | 8,081012 V | 1,23e-6 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(45.5 ms) | 9,340228 V | 9,340225 V | 2,46e-6 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| Yarım dalga doğrultucu v_çıkış(58 ms) | 8,244258 V | 8,244259 V | 1,26e-6 (mutlak) | 1,00e-2 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC basamak yanıtı v_C(50 µs) | 4,533558 V | 4,533559 V | 2,72e-7 (mutlak) | 5,00e-3 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC basamak yanıtı v_C(100 µs) | 8,895838 V | 8,895857 V | 1,94e-5 (mutlak) | 5,00e-3 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC basamak yanıtı v_C(250 µs) | 4,774535 V | 4,774536 V | 4,51e-7 (mutlak) | 5,00e-3 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC basamak yanıtı v_C(600 µs) | 3,879341 V | 3,879336 V | 5,55e-6 (mutlak) | 5,00e-3 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC basamak yanıtı v_C(1500 µs) | 5,118111 V | 5,118112 V | 5,78e-7 (mutlak) | 5,00e-3 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly); iki çözücünün de tümlev hatası dahil | geçti |
| RLC bant geçiren: en büyük göreli genlik farkı (21 frekans) | 0 | 5,767924e-12 | 5,77e-12 (mutlak) | 1,00e-9 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| RLC bant geçiren: en büyük faz farkı (21 frekans) | 0 ° | 7,403855e-12 ° | 7,40e-12 (mutlak) | 1,00e-7 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |
| Ortak yayıcılı yükselteç: en büyük göreli kazanç farkı (10 Hz – 10 MHz) | 0 | 7,307016e-7 | 7,31e-7 (mutlak) | 1,00e-5 | ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly) | geçti |

## Mikrodenetleyici emülasyonu (ATmega328P)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| DDRB yazımı: D13 çıkış alçak anı | 6,250000e-8 s | 6,250000e-8 s | 0 (mutlak) | 1,00e-12 | ldi = 1 çevrim (AVR komut kümesi) | geçti |
| İlk D13 yükselen kenarı | 1,250000e-7 s | 1,250000e-7 s | 0 (mutlak) | 1,00e-12 | ldi + out = 2 çevrim | geçti |
| Yanıp sönme kenar aralığı (DELAY=2000) en büyük sapma | 0 s | 3,252607e-19 s | 3,25e-19 (mutlak) | 1,00e-12 | (4·DELAY + 5) çevrim × 62,5 ns | geçti |
| Yanıp sönme periyodu (DELAY=500) | 2,506250e-4 s | 2,506250e-4 s | 0 (mutlak) | 1,00e-12 | 2·(4·DELAY + 5) çevrim × 62,5 ns | geçti |
| Yanıp sönme periyodu (8 MHz) | 5,012500e-4 s | 5,012500e-4 s | 0 (mutlak) | 1,00e-12 | 2·(4·DELAY + 5) çevrim × 125 ns | geçti |
| Timer0 PWM periyodu (OCR0A=63) | 1,600000e-5 s | 1,600000e-5 s | 3,39e-21 (mutlak) | 1,00e-12 | f = f_clk / (N·256), N = 1 (ATmega328P veri sayfası) | geçti |
| Timer0 PWM görev oranı (OCR0A=63) | 0,25 | 0,25 | 6,38e-16 (mutlak) | 1,00e-9 | (OCR0A + 1)/256 (evirmeyen hızlı PWM) | geçti |
| Timer0 PWM periyodu (OCR0A=191) | 1,600000e-5 s | 1,600000e-5 s | 3,39e-21 (mutlak) | 1,00e-12 | f = f_clk / (N·256), N = 1 (ATmega328P veri sayfası) | geçti |
| Timer0 PWM görev oranı (OCR0A=191) | 0,75 | 0,75 | 2,22e-16 (mutlak) | 1,00e-9 | (OCR0A + 1)/256 (evirmeyen hızlı PWM) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=0) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=0) | 5,000000e-7 s | 6,250000e-7 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=1) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=1) | 1,000000e-6 s | 1,125000e-6 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=63) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=63) | 3,200000e-5 s | 3,212500e-5 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=128) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=128) | 6,450000e-5 s | 6,462500e-5 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=200) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=200) | 1,005000e-4 s | 1,006250e-4 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 PWM (ön bölücü 8) periyodu (OCR0A=254) | 1,280000e-4 s | 1,280000e-4 s | 2,71e-20 (mutlak) | 1,00e-12 | f = f_clk / (8·256) | geçti |
| Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=254) | 1,275000e-4 s | 1,276250e-4 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası) | geçti |
| Timer0 eviren PWM (ön bölücü 8) yüksek süre (OCR0A=63) | 9,600000e-5 s | 9,587500e-5 s | 1,25e-7 (mutlak) | 1,31e-7 | (255 − OCR0A) zamanlayıcı saati (eviren hızlı PWM) | geçti |
| Timer1 PWM periyodu (ICR1 = 39999, ön bölücü 8) | 0,02 s | 0,02 s | 3,47e-18 (mutlak) | 1,00e-12 | (ICR1 + 1)·8 / f_clk = 20 ms | geçti |
| Timer1 PWM darbe genişliği (OCR1A = 2999) | 0,0015 s | 0,001500125 s | 1,25e-7 (mutlak) | 1,31e-7 | (OCR1A + 1)·8 / f_clk = 1,5 ms | geçti |
| Timer1 CTC periyodu (OCR1A=999, N=8) | 0,001 s | 0,001 s | 0 (mutlak) | 1,00e-12 | f = f_clk / (2·N·(1 + OCR1A)) (veri sayfası) | geçti |
| INT0 → D13 en büyük gecikme (üst sınır 21 µs) | 0 s | 1,037500e-5 s | 1,04e-5 (mutlak) | 2,10e-5 | eşzamanlama aralığı 20 µs + kesme yanıtı ≤ 1 µs | geçti |
| Sıfırlama sonrası ilk kenar aralığı | 1,253125e-4 s | 1,253125e-4 s | 0 (mutlak) | 1,00e-12 | (4·DELAY + 5) çevrim × 62,5 ns | geçti |
| Sıfırlama düğmesi bırakıldıktan sonra ilk kenar aralığı | 1,253125e-4 s | 1,253125e-4 s | 0 (mutlak) | 1,00e-12 | (4·DELAY + 5) çevrim × 62,5 ns | geçti |
| D13 üzerinden LED akımı (aygıt yazılımı çıkışı yüksek) | 0,01257443 A | 0,01257443 A | 1,69e-11 (göreli) | 1,00e-4 | ideal 5 V + 245,2 Ω + aynı LED modeli (DC) | geçti |
| ADC girişi / besleme oranı (yük altında) | 0,5025126 | 0,5025126 | 4,97e-11 (göreli) | 1,00e-9 | R_B / (R_A + R_B) | geçti |
| Karma analiz: LED akımı yükselen kenar anı | 0,00100075 s | 0,001000753 s | 3,37e-9 (mutlak) | 2,00e-8 | aygıt yazılımı çevrim sayımı (2 + 2·8005 çevrim) | geçti |
| Karma analiz: sıfırlama düğmesi bırakıldıktan sonra LED akımının yükselen kenarı | 0,001200187 s | 0,001200191 s | 3,37e-9 (mutlak) | 2,00e-8 | bırakma anını izleyen ilk işlemci çevrimi + 2 çevrim (ldi + out) | geçti |
| Uyanma anından 1 ps önce kapanan anahtar: RC gerilimi, 100 µs sonra | 2,161667 V | 2,162233 V | 2,62e-4 (göreli) | 2,00e-3 | V_th + (V_0 − V_th)·e^(−t/τ), τ = (R_S ∥ R_P)·C | geçti |
| Arduino'nun yanındaki NE555 (C = 2,2 nF): salınım periyodu, 0,15 s sonra | 3,237301e-5 s | 3,250910e-5 s | 4,20e-3 (göreli) | 1,00e-2 | (R_A + R_B)·C·ln 2 + (R_B + R_A∥R_on)·C·ln((⅔V − V_th)/(⅓V − V_th)); model her geçişe 100 ns ekler | geçti |

## Örnek devreler (19 zorunlu örnek)

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Temel direnç devresi: Direnç akımı | 0,009 A | 0,009 A | 1,93e-16 (göreli) | 1,00e-9 | I = V/R | geçti |
| Temel direnç devresi: Direnç gerilimi | 9 V | 9 V | 0 (göreli) | 1,00e-9 | Kirchhoff gerilim yasası | geçti |
| Temel direnç devresi: Dirençte harcanan güç | 0,081 W | 0,081 W | 1,71e-16 (göreli) | 1,00e-9 | P = V²/R | geçti |
| Temel direnç devresi: Kaynağın verdiği toplam güç | 0,081 W | 0,081 W | 1,71e-16 (göreli) | 1,00e-9 | güç dengesi | geçti |
| Seri direnç devresi: Devre akımı | 0,002 A | 0,002 A | 0 (göreli) | 1,00e-9 | I = V/(R1+R2+R3) | geçti |
| Seri direnç devresi: n2 düğüm gerilimi | 10 V | 10 V | 0 (göreli) | 1,00e-9 | V·(R2+R3)/(R1+R2+R3) | geçti |
| Seri direnç devresi: n3 düğüm gerilimi | 6 V | 6 V | 0 (göreli) | 1,00e-9 | V·R3/(R1+R2+R3) | geçti |
| Seri direnç devresi: Kaynağın gördüğü eşdeğer direnç | 6000 Ω | 6000 Ω | 0 (göreli) | 1,00e-9 | R1 + R2 + R3 | geçti |
| Paralel direnç devresi: Toplam kaynak akımı | 0,11 A | 0,11 A | 0 (göreli) | 1,00e-9 | I = V/Reş | geçti |
| Paralel direnç devresi: R2 kol akımı | 0,03 A | 0,03 A | 0 (göreli) | 1,00e-9 | I2 = V/R2 | geçti |
| Paralel direnç devresi: Eşdeğer direnç | 54,54545 Ω | 54,54545 Ω | 0 (göreli) | 1,00e-9 | 1/(1/R1 + 1/R2 + 1/R3) | geçti |
| Paralel direnç devresi: Kirchhoff akım yasası artığı (I − I1 − I2 − I3) | 0 A | 3,469447e-18 A | 3,47e-18 (mutlak) | 1,00e-12 | ΣI = 0 | geçti |
| Gerilim bölücü: Çıkış gerilimi | 3,267327 V | 3,267327 V | 1,36e-16 (göreli) | 1,00e-9 | V·R2/(R1+R2) | geçti |
| Gerilim bölücü: Bölücü akımı | 9,900990e-4 A | 9,900990e-4 A | 2,19e-16 (göreli) | 1,00e-9 | V/(R1+R2) | geçti |
| LED ve seri direnç: LED akımı | 0,01394099 A | 0,01394099 A | 2,05e-12 (göreli) | 1,00e-6 | V = I·(R+rs) + n·Vt·ln(1 + I/Is) denkleminin ikiye bölme çözümü | geçti |
| LED ve seri direnç: LED ileri gerilimi | 1,932983 V | 1,932983 V | 3,26e-12 (göreli) | 1,00e-6 | Vf = V − I·R | geçti |
| LED ve seri direnç: Normalize parlaklık | 0,6970493 | 0,6970493 | 2,05e-12 (göreli) | 1,00e-6 | clamp(I/I_anma, 0, 1) | geçti |
| Butonlu LED devresi: Butona basılmadan önce LED akımı (0,5 ms) | 0 A | 3,953230e-9 A | 3,95e-9 (mutlak) | 1,00e-7 | açık anahtar (1 GΩ) | geçti |
| Butonlu LED devresi: Buton basılıyken LED akımı (2 ms) | 0,009462607 A | 0,009462607 A | 3,01e-12 (göreli) | 1,00e-5 | Shockley denkleminin ikiye bölme çözümü (R = 330 Ω + 0,01 Ω kontak) | geçti |
| Butonlu LED devresi: Buton bırakıldıktan sonra LED akımı (3,8 ms) | 0 A | 3,953230e-9 A | 3,95e-9 (mutlak) | 1,00e-7 | açık anahtar (1 GΩ) | geçti |
| RC yükleme devresi: Bir zaman sabiti sonunda kondansatör gerilimi (τ = 1 ms) | 3,160603 V | 3,160606 V | 1,05e-6 (göreli) | 1,00e-4 | V·(1 − e⁻¹) ≈ %63,2 | geçti |
| RC yükleme devresi: t = τ anında son değere oran | 0,6321206 | 0,6321212 | 1,05e-6 (göreli) | 1,00e-4 | 1 − e⁻¹ = 0,6321 | geçti |
| RC yükleme devresi: t = 3τ anında gerilim | 4,751065 V | 4,751066 V | 3,13e-7 (göreli) | 1,00e-4 | V·(1 − e⁻³) | geçti |
| RC yükleme devresi: t = 5τ anında gerilim | 4,96631 V | 4,966311 V | 6,88e-8 (göreli) | 1,00e-4 | V·(1 − e⁻⁵) | geçti |
| RC alçak geçiren süzgeç: fc frekansında kazanç | 0,7071068 | 0,7071068 | 1,57e-16 (göreli) | 1,00e-9 | \|H(fc)\| = 1/√2 | geçti |
| RC alçak geçiren süzgeç: fc frekansında faz | -45 ° | -45 ° | 1,58e-16 (göreli) | 1,00e-9 | −arctan(f/fc) | geçti |
| RC alçak geçiren süzgeç: 10·fc frekansında kazanç | 0,09950372 | 0,09950372 | 1,39e-16 (göreli) | 1,00e-9 | 1/√(1 + (f/fc)²) | geçti |
| RC alçak geçiren süzgeç: Motorun bulduğu −3 dB kesim frekansı | 994,7184 Hz | 994,7184 Hz | 1,14e-16 (göreli) | 1,00e-3 | fc = 1/(2πRC) | geçti |
| RL devresi (basamak yanıtı): t = τ anında bobin akımı | 0,03160603 A | 0,03160606 A | 1,05e-6 (göreli) | 1,00e-4 | (V/R)·(1 − e⁻¹) | geçti |
| RL devresi (basamak yanıtı): t = 5τ anında bobin akımı | 0,0496631 A | 0,04966311 A | 6,88e-8 (göreli) | 1,00e-4 | (V/R)·(1 − e⁻⁵) | geçti |
| RL devresi (basamak yanıtı): t = τ anında bobin gerilimi | 1,839397 V | 1,839394 V | 1,80e-6 (göreli) | 1,00e-4 | V·e⁻¹ | geçti |
| Seri RLC rezonans devresi: Rezonansta kazanç | 1 | 1 | 2,22e-16 (göreli) | 1,00e-9 | \|H(f0)\| = 1 (XL = XC) | geçti |
| Seri RLC rezonans devresi: Rezonansta faz | 0 ° | 7,954417e-14 ° | 7,95e-14 (mutlak) | 1,00e-6 | faz(f0) = 0 | geçti |
| Seri RLC rezonans devresi: Motorun bulduğu rezonans frekansı | 5032,921 Hz | 5032,921 Hz | 6,89e-10 (göreli) | 1,00e-6 | f0 = 1/(2π√(LC)) | geçti |
| Seri RLC rezonans devresi: Kalite faktörü | 6,324555 | 6,324555 | 2,15e-10 (göreli) | 5,00e-3 | Q = (1/R)·√(L/C) | geçti |
| Seri RLC rezonans devresi: −3 dB bant genişliği | 795,7747 Hz | 795,7747 Hz | 4,74e-10 (göreli) | 5,00e-3 | BW = R/(2πL) | geçti |
| Diyot doğrultucu (yarım dalga): Çıkış tepe gerilimi | 9,382335 V | 9,382333 V | 1,62e-7 (göreli) | 5,00e-4 | tepe anında Shockley denkleminin ikiye bölme çözümü (Vp = 10 V) | geçti |
| Diyot doğrultucu (yarım dalga): Negatif alternansta çıkış (t = 15 ms) | 0 V | -3,051269e-5 V | 3,05e-5 (mutlak) | 1,00e-3 | ters kutuplu diyot: \|V\| ≤ Is·RL | geçti |
| Diyot doğrultucu (yarım dalga): Çıkış frekansı | 50 Hz | 50 Hz | 4,25e-8 (göreli) | 1,00e-3 | yarım dalga doğrultma: f_çıkış = f_giriş | geçti |
| Transistörlü anahtar (NPN): Kesimde kolektör gerilimi (Vin = 0) | 5 V | 5 V | 1,00e-9 (göreli) | 1,00e-6 | IC ≈ 0 → VC = VCC | geçti |
| Transistörlü anahtar (NPN): Doyumda kolektör gerilimi (Vin = 5 V) | 0,1 V | 0,04359515 V | 5,64e-2 (mutlak) | 1,00e-1 | el hesabı: VCE(sat) ≈ 0,05–0,2 V | geçti |
| Transistörlü anahtar (NPN): Doyumda kolektör akımı | 0,0049 A | 0,004956405 A | 1,15e-2 (göreli) | 3,00e-2 | el hesabı: (VCC − VCE(sat))/RC ≈ 4,9 mA | geçti |
| Transistörlü anahtar (NPN): Doyumda baz akımı | 4,300000e-4 A | 4,298895e-4 A | 2,57e-4 (göreli) | 6,00e-2 | el hesabı: (Vin − 0,7 V)/RB ≈ 0,43 mA | geçti |
| MOSFET anahtar (N kanal): Kesimde savak gerilimi (VGS = 0) | 12 V | 12 V | 4,82e-10 (göreli) | 1,00e-6 | ID ≈ 0 → VD = VDD | geçti |
| MOSFET anahtar (N kanal): İletimde savak akımı (VGS = 5 V) | 0,04935365 A | 0,04935365 A | 9,80e-14 (göreli) | 1,00e-6 | seviye 1 triyot denklemi + yük doğrusu, ikiye bölme çözümü | geçti |
| MOSFET anahtar (N kanal): İletimde savak gerilimi (VGS = 5 V) | 0,1551235 V | 0,1551235 V | 7,48e-12 (göreli) | 1,00e-5 | VDS(iç) + ID·rd | geçti |
| İşlemsel yükselteç (eviren yükselteç): Çıkış gerilimi | -5 V | -4,999723 V | 5,54e-5 (göreli) | 5,00e-4 | Vçıkış = −(Rgeri/Rgiriş)·Vgiriş (ideal işlemsel yükselteç) | geçti |
| İşlemsel yükselteç (eviren yükselteç): Eviren giriş (sanal toprak) | 0 V | 2,518613e-5 V | 2,52e-5 (mutlak) | 1,00e-3 | V(−) ≈ V(+) = 0 | geçti |
| İşlemsel yükselteç (eviren yükselteç): Giriş direncinden geçen akım | 5,000000e-4 A | 4,999748e-4 A | 5,04e-5 (göreli) | 5,00e-4 | Vgiriş/Rgiriş | geçti |
| Sayısal VE kapısı (74HC08): A=0, B=0 → Y (50 ns) | 0 mantık | 0 mantık | 0 (mutlak) | 0 | doğruluk tablosu | geçti |
| Sayısal VE kapısı (74HC08): A=1, B=0 → Y (150 ns) | 0 mantık | 0 mantık | 0 (mutlak) | 0 | doğruluk tablosu | geçti |
| Sayısal VE kapısı (74HC08): A=1, B=1 → Y (250 ns) | 1 mantık | 1 mantık | 0 (mutlak) | 0 | doğruluk tablosu | geçti |
| Sayısal VE kapısı (74HC08): A=0, B=1 → Y (350 ns) | 0 mantık | 0 mantık | 0 (mutlak) | 0 | doğruluk tablosu | geçti |
| Sayısal VE kapısı (74HC08): Çıkış yükselen kenarı | 2,080000e-7 s | 2,080000e-7 s | 0 (mutlak) | 1,00e-15 | B kenarı (200 ns) + yayılım gecikmesi (8 ns) | geçti |
| Sayısal VE kapısı (74HC08): Çıkış düşen kenarı | 3,080000e-7 s | 3,080000e-7 s | 0 (mutlak) | 1,00e-15 | A kenarı (300 ns) + yayılım gecikmesi (8 ns) | geçti |
| Sayısal flip-flop (74HC74 ikiye bölücü): Q çıkış periyodu | 2,000000e-6 s | 2,000000e-6 s | 0 (göreli) | 1,00e-12 | 2 × saat periyodu | geçti |
| Sayısal flip-flop (74HC74 ikiye bölücü): Q görev oranı | 0,5 | 0,5 | 2,22e-16 (göreli) | 1,00e-12 | ikiye bölücü: %50 | geçti |
| Sayısal flip-flop (74HC74 ikiye bölücü): Saat kenarından Q değişimine gecikme | 1,500000e-8 s | 1,500000e-8 s | 6,95e-23 (mutlak) | 1,00e-15 | yayılım gecikmesi parametresi (15 ns) | geçti |
| PWM sinyali ve RC süzgeç: PWM frekansı | 1000 Hz | 1000 Hz | 0 (göreli) | 1,00e-4 | kaynak ayarı | geçti |
| PWM sinyali ve RC süzgeç: PWM görev oranı | 0,25 | 0,25 | 6,66e-16 (göreli) | 2,00e-3 | kaynak ayarı (%50 geçiş noktaları) | geçti |
| PWM sinyali ve RC süzgeç: Süzgeç çıkışı ortalaması (kararlı durum) | 1,25 V | 1,25 V | 4,47e-8 (göreli) | 2,00e-3 | ortalama = D·V | geçti |
| PWM sinyali ve RC süzgeç: Süzgeç çıkışı en büyük değeri | 1,74966 V | 1,749043 V | 3,53e-4 (göreli) | 2,00e-3 | V·(1 − e^(−DT/τ))/(1 − e^(−T/τ)) | geçti |
| PWM sinyali ve RC süzgeç: Süzgeç çıkışı en küçük değeri | 0,8264809 V | 0,8268287 V | 4,21e-4 (göreli) | 2,00e-3 | Vmaks·e^(−(1−D)T/τ) | geçti |
| NE555 osilatör (kararsız çalışma): Salınım frekansı | 686,9976 Hz | 686,1853 Hz | 1,18e-3 (göreli) | 5,00e-3 | f = 1/(ln2·(R1 + 2·R2)·C) | geçti |
| NE555 osilatör (kararsız çalışma): Görev oranı | 0,5238095 | 0,5232948 | 9,83e-4 (göreli) | 5,00e-3 | (R1 + R2)/(R1 + 2·R2) | geçti |
| NE555 osilatör (kararsız çalışma): Kondansatör üst eşiği | 3,333333 V | 3,333333 V | 2,75e-10 (göreli) | 5,00e-3 | 2/3·VCC | geçti |
| NE555 osilatör (kararsız çalışma): Kondansatör alt eşiği | 1,666667 V | 1,666503 V | 9,80e-5 (göreli) | 5,00e-3 | 1/3·VCC | geçti |
| Arduino Uno LED aygıt yazılımı: D13 tersleme aralığı (aygıt yazılımı zamanlaması) | 5,003125e-4 s | 5,003125e-4 s | 0 (mutlak) | 1,00e-12 | (4·DELAY + 5) çevrim × 62,5 ns (komut çevrim sayıları) | geçti |
| Arduino Uno LED aygıt yazılımı: Yanıp sönme frekansı | 999,3754 Hz | 999,3754 Hz | 2,28e-16 (göreli) | 1,00e-9 | 1/(2 × tersleme aralığı) | geçti |
| Arduino Uno LED aygıt yazılımı: LED akımı (D13 yüksek) | 0,01257443 A | 0,01257443 A | 1,47e-11 (göreli) | 1,00e-4 | Shockley denkleminin ikiye bölme çözümü (5 V, 245,2 Ω) | geçti |
| Arduino Uno LED aygıt yazılımı: LED akımı (D13 alçak) | 0 A | 6,250707e-23 A | 6,25e-23 (mutlak) | 1,00e-6 | çıkış 0 V | geçti |

## bench-instruments

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Multimetre: 9 V pil gerilimi | 8,999999 V | 8,999999 V | 0 (göreli) | 1,00e-12 | Bölücü: 1,5 Ω iç direnç, 10 MΩ giriş | geçti |
| Multimetre: ters prob | -9 V | -9 V | 0 (göreli) | 1,00e-12 | Kutup | geçti |
| Multimetre: 1 MΩ / 1 MΩ bölücü (yüklü) | 4,761905 V | 4,761905 V | 1,87e-16 (göreli) | 1,00e-12 | 10 MΩ giriş direnci paralel | geçti |
| Multimetre: seri akım | 0,0089991 A | 0,0089991 A | 1,93e-16 (göreli) | 1,00e-12 | V / (R + 0,1 Ω şönt) | geçti |
| Multimetre: direnç 10 Ω | 10 Ω | 10 Ω | 0 (göreli) | 1,00e-9 | R = V / I (sınama kaynağı 0,5 V / 1 kΩ) | geçti |
| Multimetre: direnç 4700 Ω | 4700 Ω | 4700 Ω | 0 (göreli) | 1,00e-9 | R = V / I (sınama kaynağı 0,5 V / 1 kΩ) | geçti |
| Multimetre: direnç 2200000 Ω | 2,200000e+6 Ω | 2,200000e+6 Ω | 2,50e-14 (göreli) | 1,00e-9 | R = V / I (sınama kaynağı 0,5 V / 1 kΩ) | geçti |
| Multimetre: diyot ileri gerilimi | 0,5971843 V | 0,5971843 V | 1,86e-16 (göreli) | 1,00e-9 | Shockley + Lambert W (2,8 V / 2,2 kΩ sınama kaynağı) | geçti |
| Multimetre: akım girişinden kısa devre akımı | 5,625 A | 5,625 A | 0 (göreli) | 1,00e-12 | V / (r_iç + R_şönt) | geçti |
| Multimetre: 5 V tepe sinüsün etkin değeri | 3,535534 V | 3,533857 V | 4,74e-4 (göreli) | 1,00e-3 | V_tepe / √2 | geçti |
| Multimetre: sinüs frekansı | 50 Hz | 49,98527 Hz | 2,95e-4 (göreli) | 1,00e-3 | Kaynak frekansı | geçti |
| Multimetre: ofsetli sinüsün ortalaması | 3 V | 3 V | 2,22e-15 (göreli) | 1,00e-3 | DC bileşen | geçti |
| Multimetre: ofsetli sinüsün AC etkin değeri | 0,7071068 V | 0,7068742 V | 3,29e-4 (göreli) | 2,00e-3 | AC bağlaşımlı etkin değer | geçti |
| Multimetre: kare dalga akımı etkin değeri | 0,01998002 A | 0,0199667 A | 6,67e-4 (göreli) | 3,00e-3 | Simetrik kare dalga: I_etkin = I_tepe | geçti |
| Osiloskop K1 tepe-tepe (2 V sinüs) | 4 V | 3,998371 V | 4,07e-4 (göreli) | 2,00e-3 | 2·V_tepe | geçti |
| Osiloskop K1 etkin değer | 1,414214 V | 1,413749 V | 3,29e-4 (göreli) | 2,00e-3 | V_tepe / √2 | geçti |
| Osiloskop K1 frekans | 1000 Hz | 1000 Hz | 1,14e-16 (göreli) | 1,00e-3 | Kaynak frekansı | geçti |
| Osiloskop K2 tepe-tepe (0–3 V kare) | 3 V | 3 V | 0 (göreli) | 2,00e-3 | Kare dalga genliği | geçti |
| Osiloskop K2 ortalama | 1,5 V | 1,5 V | 5,92e-16 (göreli) | 5,00e-3 | %50 görev oranı | geçti |
| Osiloskop K2 frekans | 500 Hz | 500 Hz | 3,41e-16 (göreli) | 1,00e-3 | Kaynak frekansı | geçti |
| Osiloskop izi: sinüsten en büyük sapma (ekran sayımı) | 0 sayım | 0,4669093 sayım | 4,67e-1 (mutlak) | 1,50e+0 | 8 bit düşey çözünürlük, 32 sayım/bölme | geçti |
| Osiloskop giriş akımı (1 MΩ) | 2,500000e-6 A | 2,500000e-6 A | 1,69e-16 (göreli) | 1,00e-12 | V / R_giriş | geçti |
| Fonksiyon üreteci frekansı (kadran 5 × 100 Hz) | 500 Hz | 500,0182 Hz | 3,64e-5 (göreli) | 1,00e-3 | kadran × kademe | geçti |
| Fonksiyon üreteci: 50 Ω yükte etkin değer | 0,707105 V | 0,7068854 V | 3,11e-4 (göreli) | 1,00e-3 | Çıkış empedansı / yük bölücüsü | geçti |
| Fonksiyon üreteci: kare dalga etkin değeri | 2,999835 V | 2,997834 V | 6,67e-4 (göreli) | 3,00e-3 | Simetrik kare dalga: V_etkin = V_tepe | geçti |
| Fonksiyon üreteci: üçgen dalga etkin değeri | 1,731956 V | 1,731956 V | 6,54e-15 (göreli) | 2,00e-3 | Üçgen dalga: V_etkin = V_tepe / √3 | geçti |
| Fonksiyon üreteci: DC ofset | 1,499918 V | 1,499918 V | 3,27e-14 (göreli) | 1,00e-3 | Ortalama değer = ofset | geçti |
| Fonksiyon üreteci AC giriş kaynağı: RC alçak geçiren, en büyük karmaşık hata | 0 | 1,037034e-15 | 1,04e-15 (mutlak) | 1,00e-9 | 1/(1 + jω(R + 50 Ω)C) | geçti |
| Fonksiyon üreteci AC giriş kaynağı: −3 dB kesim frekansı | 1000 Hz | 1000 Hz | 2,68e-11 (göreli) | 1,00e-6 | 1/(2π(R + 50 Ω)C) | geçti |

## digital-logic-family

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Kapı dizisi nand (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nor (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi and (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi or (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi xor (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi xnor (2 giriş): eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nand (3 giriş): eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nor (3 giriş): eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi and (3 giriş): eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi or (3 giriş): eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nand (4 giriş): eşleşen satır | 16 satır | 16 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nor (4 giriş): eşleşen satır | 16 satır | 16 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi and (4 giriş): eşleşen satır | 16 satır | 16 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi or (4 giriş): eşleşen satır | 16 satır | 16 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi nand (8 giriş): eşleşen satır | 256 satır | 256 satır | 0 (mutlak) | 0 | Boole işlevi (bağımsız hesap) | geçti |
| Kapı dizisi not (altılı): eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | Boole işlevi | geçti |
| Kapı dizisi buffer (altılı): eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | Boole işlevi | geçti |
| Kapı dizisi açık akaç NAND: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74HC03 işlev tablosu | geçti |
| Kapı dizisi açık giriş (TTL): eşleşen satır | 1 satır | 1 satır | 0 (mutlak) | 0 | 74LS: açık giriş yüksek | geçti |
| Kapı dizisi açık giriş (CMOS): eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | CMOS: açık giriş belirsiz | geçti |
| CD4013: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | CD4013B veri sayfası işlev tablosu | geçti |
| 74x107: eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | 74HC107 veri sayfası işlev tablosu | geçti |
| 74x109: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | 74HC109 veri sayfası işlev tablosu | geçti |
| 74x112: eşleşen satır | 6 satır | 6 satır | 0 (mutlak) | 0 | 74HC112 veri sayfası işlev tablosu | geçti |
| CD4027: eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | CD4027B veri sayfası işlev tablosu | geçti |
| 74x174: eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | 74x174 veri sayfası işlev tablosu | geçti |
| 74x273: eşleşen satır | 8 satır | 8 satır | 0 (mutlak) | 0 | 74x273 veri sayfası işlev tablosu | geçti |
| 74x175: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74HC175 veri sayfası işlev tablosu | geçti |
| 74x374: eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | 74HC374 veri sayfası işlev tablosu | geçti |
| 74x373: eşleşen satır | 5 satır | 5 satır | 0 (mutlak) | 0 | 74HC373 veri sayfası işlev tablosu | geçti |
| 74x377: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74HC377 veri sayfası işlev tablosu | geçti |
| 74x259: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | 74HC259 veri sayfası işlev tablosu | geçti |
| CD4043: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | CD4043B veri sayfası işlev tablosu | geçti |
| 74x173: eşleşen satır | 5 satır | 5 satır | 0 (mutlak) | 0 | 74HC173 veri sayfası işlev tablosu | geçti |
| 74x161: eşleşen satır | 25 satır | 25 satır | 0 (mutlak) | 0 | SN74HC161 veri sayfası işlev tablosu | geçti |
| 74x163: eşleşen satır | 26 satır | 26 satır | 0 (mutlak) | 0 | SN74HC163 veri sayfası işlev tablosu | geçti |
| 74x191: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | SN74HC191 veri sayfası işlev tablosu | geçti |
| 74x193: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | SN74HC193 veri sayfası işlev tablosu | geçti |
| 74x390: eşleşen satır | 13 satır | 13 satır | 0 (mutlak) | 0 | SN74HC390 veri sayfası BCD sayma dizisi | geçti |
| 74x90: eşleşen satır | 14 satır | 14 satır | 0 (mutlak) | 0 | SN74LS90 veri sayfası BCD sayma dizisi | geçti |
| 74x393: eşleşen satır | 19 satır | 19 satır | 0 (mutlak) | 0 | SN74HC393 veri sayfası sayma dizisi | geçti |
| 74x93: eşleşen satır | 19 satır | 19 satır | 0 (mutlak) | 0 | SN74LS93 veri sayfası sayma dizisi | geçti |
| CD4022: eşleşen satır | 13 satır | 13 satır | 0 (mutlak) | 0 | CD4022B veri sayfası zamanlama çizelgesi | geçti |
| CD4040: eşleşen satır | 47 satır | 47 satır | 0 (mutlak) | 0 | CD4040B: kat n çıkışı = ⌊sayı / 2ⁿ⁻¹⌋ mod 2 | geçti |
| CD4020: eşleşen satır | 52 satır | 52 satır | 0 (mutlak) | 0 | CD4020B: kat n çıkışı = ⌊sayı / 2ⁿ⁻¹⌋ mod 2 | geçti |
| CD4024: eşleşen satır | 43 satır | 43 satır | 0 (mutlak) | 0 | CD4024B: kat n çıkışı = ⌊sayı / 2ⁿ⁻¹⌋ mod 2 | geçti |
| CD4060: eşleşen satır | 52 satır | 52 satır | 0 (mutlak) | 0 | CD4060B: kat n çıkışı = ⌊sayı / 2ⁿ⁻¹⌋ mod 2 | geçti |
| CD4060 osilatör: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74HC4060 mantık şeması | geçti |
| CD4026: eşleşen satır | 13 satır | 13 satır | 0 (mutlak) | 0 | CD4026B veri sayfası çıkış çizelgesi | geçti |
| CD4033: eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | CD4033B veri sayfası işlev açıklaması | geçti |
| CD4029: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | CD4029B veri sayfası işlev tablosu | geçti |
| CD4510: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | CD4510B veri sayfası işlev tablosu | geçti |
| CD4516: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | CD4516B veri sayfası işlev tablosu | geçti |
| CD4518: eşleşen satır | 15 satır | 15 satır | 0 (mutlak) | 0 | CD4518B veri sayfası işlev tablosu | geçti |
| CD4520: eşleşen satır | 21 satır | 21 satır | 0 (mutlak) | 0 | CD4520B veri sayfası işlev tablosu | geçti |
| 74x164: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | SN74HC164 veri sayfası işlev tablosu | geçti |
| 74x165: eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | SN74HC165 veri sayfası işlev tablosu | geçti |
| 74x166: eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | SN74HC166 veri sayfası işlev tablosu | geçti |
| 74x194: eşleşen satır | 6 satır | 6 satır | 0 (mutlak) | 0 | SN74HC194 veri sayfası işlev tablosu | geçti |
| 74x195: eşleşen satır | 5 satır | 5 satır | 0 (mutlak) | 0 | SN74HC195 veri sayfası işlev tablosu | geçti |
| CD4094: eşleşen satır | 7 satır | 7 satır | 0 (mutlak) | 0 | CD4094B veri sayfası işlev tablosu | geçti |
| 74x594: eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | SN74HC594 veri sayfası işlev tablosu | geçti |
| 74x597: eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | SN74HC597 veri sayfası işlev tablosu | geçti |
| CD4015: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | CD4015B veri sayfası işlev tablosu | geçti |
| CD4021: eşleşen satır | 5 satır | 5 satır | 0 (mutlak) | 0 | CD4021B veri sayfası işlev tablosu | geçti |
| 74x138: eşleşen satır | 11 satır | 11 satır | 0 (mutlak) | 0 | SN74HC138 veri sayfası doğruluk tablosu | geçti |
| 74x139: eşleşen satır | 5 satır | 5 satır | 0 (mutlak) | 0 | SN74HC139 veri sayfası doğruluk tablosu | geçti |
| 74x154: eşleşen satır | 17 satır | 17 satır | 0 (mutlak) | 0 | SN74HC154 veri sayfası doğruluk tablosu | geçti |
| CD4028: eşleşen satır | 16 satır | 16 satır | 0 (mutlak) | 0 | CD4028B veri sayfası doğruluk tablosu | geçti |
| CD4514: eşleşen satır | 6 satır | 6 satır | 0 (mutlak) | 0 | CD4514B veri sayfası işlev tablosu | geçti |
| CD4511: eşleşen satır | 19 satır | 19 satır | 0 (mutlak) | 0 | CD4511B veri sayfası doğruluk tablosu | geçti |
| 74x47: eşleşen satır | 20 satır | 20 satır | 0 (mutlak) | 0 | SN74LS47 veri sayfası doğruluk tablosu | geçti |
| 74x151: eşleşen satır | 17 satır | 17 satır | 0 (mutlak) | 0 | 74x151 veri sayfası doğruluk tablosu | geçti |
| 74x251: eşleşen satır | 17 satır | 17 satır | 0 (mutlak) | 0 | 74x251 veri sayfası doğruluk tablosu | geçti |
| 74x153: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | 74x153 veri sayfası doğruluk tablosu | geçti |
| 74x253: eşleşen satır | 9 satır | 9 satır | 0 (mutlak) | 0 | 74x253 veri sayfası doğruluk tablosu | geçti |
| 74x157: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x157 veri sayfası doğruluk tablosu | geçti |
| 74x158: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x158 veri sayfası doğruluk tablosu | geçti |
| 74x257: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x257 veri sayfası doğruluk tablosu | geçti |
| 74x147: eşleşen satır | 11 satır | 11 satır | 0 (mutlak) | 0 | SN74HC147 veri sayfası doğruluk tablosu | geçti |
| 74x148: eşleşen satır | 10 satır | 10 satır | 0 (mutlak) | 0 | SN74HC148 veri sayfası doğruluk tablosu | geçti |
| 74x283: eşleşen satır | 512 satır | 512 satır | 0 (mutlak) | 0 | İkili toplama (bağımsız hesap) | geçti |
| 74x85: eşleşen satır | 11 satır | 11 satır | 0 (mutlak) | 0 | SN74HC85 veri sayfası doğruluk tablosu | geçti |
| 74x688: eşleşen satır | 6 satır | 6 satır | 0 (mutlak) | 0 | SN74HC688 veri sayfası doğruluk tablosu | geçti |
| 74x125: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x125 veri sayfası işlev tablosu | geçti |
| 74x126: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x126 veri sayfası işlev tablosu | geçti |
| 74x244: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x244 veri sayfası işlev tablosu | geçti |
| 74x240: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x240 veri sayfası işlev tablosu | geçti |
| 74x241: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | 74x241 veri sayfası işlev tablosu | geçti |
| 74x541: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74x541 veri sayfası işlev tablosu | geçti |
| 74x540: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74x540 veri sayfası işlev tablosu | geçti |
| 74x365: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74HC365 veri sayfası işlev tablosu | geçti |
| 74x367: eşleşen satır | 2 satır | 2 satır | 0 (mutlak) | 0 | 74HC367 veri sayfası işlev tablosu | geçti |
| 74x245: eşleşen satır | 3 satır | 3 satır | 0 (mutlak) | 0 | SN74HC245 veri sayfası işlev tablosu | geçti |
| CD4049: eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | CD4049 veri sayfası işlev tablosu | geçti |
| CD4050: eşleşen satır | 4 satır | 4 satır | 0 (mutlak) | 0 | CD4050 veri sayfası işlev tablosu | geçti |

## links

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| max232 3 kΩ yükte sürücü çıkışı | 7 V | 7,083326 V | 8,33e-2 (mutlak) | 6,00e-1 | Veri sayfası, tipik | geçti |
| max3232 3 kΩ yükte sürücü çıkışı | 5,3 V | 5,32258 V | 2,26e-2 (mutlak) | 3,00e-1 | Veri sayfası, tipik | geçti |

## models-drivers

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| L293D V_OH, I_OH = −0,6 A, VCC2 = 12 V | 10,6 V | 10,60001 V | 1,17e-6 (göreli) | 2,00e-4 | TI SLRS008D §6.5: V_OH = VCC2 − 1,4 V (tipik) | geçti |
| L293D V_OL, I_OL = 0,6 A | 1,2 V | 1,199988 V | 1,03e-5 (göreli) | 2,00e-4 | TI SLRS008D §6.5: V_OL = 1,2 V (tipik) | geçti |
| L293D V_OKH, I_OK = 0,6 A | 13,3 V | 13,3 V | 8,99e-14 (göreli) | 1,00e-4 | TI SLRS008D §6.5: V_OKH = VCC2 + 1,3 V (tipik) | geçti |
| L293D V_OKL, I_OK = 0,6 A | -1,3 V | -1,3 V | 5,24e-13 (göreli) | 1,00e-4 | TI SLRS008D §6.5: V_OKL = 1,3 V (tipik, toprağın altında) | geçti |
| L293D I_CC1, bütün çıkışlar yüksek | 0,013 A | 0,01299882 A | 9,08e-5 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D I_CC2, bütün çıkışlar yüksek | 0,014 A | 0,01400009 A | 6,50e-6 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D I_CC1, bütün çıkışlar alçak | 0,035 A | 0,03499682 A | 9,08e-5 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D I_CC2, bütün çıkışlar alçak | 0,002 A | 0,002 A | 4,80e-8 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D I_CC1, bütün çıkışlar kapalı | 0,008 A | 0,007999274 A | 9,08e-5 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D I_CC2, bütün çıkışlar kapalı | 0,002 A | 0,002 A | 4,80e-8 (göreli) | 1,00e-3 | TI SLRS008D §6.5 (tipik) | geçti |
| L293D köprü akımı, 20 Ω yük, ileri | 0,4706468 A | 0,4706513 A | 9,60e-6 (göreli) | 1,00e-5 | Kapalı biçim: (VCC2 − V0_H − V0_L)/(R_L + 2·R_ç) | geçti |
| L293D köprü akımı, 20 Ω yük, geri | -0,4706468 A | -0,4706513 A | 9,60e-6 (göreli) | 1,00e-5 | Simetri: yön değişir | geçti |
| L293D alt kenetleme, endüktif yük kapatılınca | -1,296821 V | -1,296821 V | 5,64e-7 (göreli) | 2,00e-2 | Diyot denklemi, veri sayfası noktası (0,6 A, 1,3 V) ile I_s | geçti |
| L298 V_CEsat(H), I_L = 1 A | 22,65 V | 22,65 V | 6,50e-13 (göreli) | 1,00e-4 | ST DS0218 Tablo 4: V_CEsat(H) = 1.35 V (tipik) | geçti |
| L298 V_CEsat(L), I_L = 1 A | 1,2 V | 1,2 V | 5,00e-13 (göreli) | 1,00e-4 | ST DS0218 Tablo 4: V_CEsat(L) = 1.2 V (tipik) | geçti |
| L298 V_CEsat(H), I_L = 2 A | 22 V | 22 V | 6,50e-13 (göreli) | 1,00e-4 | ST DS0218 Tablo 4: V_CEsat(H) = 2 V (tipik) | geçti |
| L298 V_CEsat(L), I_L = 2 A | 1,7 V | 1,7 V | 5,00e-13 (göreli) | 1,00e-4 | ST DS0218 Tablo 4: V_CEsat(L) = 1.7 V (tipik) | geçti |
| L298 köprü akımı (10 Ω yük, 0,5 Ω algılama) | 0,9098712 A | 0,9098712 A | 1,06e-12 (göreli) | 1,00e-5 | Kapalı biçim, ST DS0218 Tablo 4 doğruları | geçti |
| L298 algılama gerilimi | 0,4549356 V | 0,4549356 V | 1,02e-11 (göreli) | 1,00e-5 | V_sense = I·R_s | geçti |
| L298 I_S, V_en = H, V_i = L | 0,013 A | 0,013 A | 0 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |
| L298 I_SS, V_en = H, V_i = L | 0,024 A | 0,02399782 A | 9,08e-5 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |
| L298 I_S, V_en = H, V_i = H | 0,05 A | 0,05000017 A | 3,31e-6 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |
| L298 I_SS, V_en = H, V_i = H | 0,007 A | 0,006999364 A | 9,08e-5 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |
| L298 I_S, V_en = L (en büyük değer) | 0,004 A | 0,004 A | 0 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |
| L298 I_SS, V_en = L (en büyük değer) | 0,006 A | 0,005999455 A | 9,08e-5 (göreli) | 1,00e-3 | ST DS0218 Tablo 4 | geçti |

## models-extended

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Köprü doğrultucu DC çıkış gerilimi | 10,52378 V | 10,52378 V | 2,54e-9 (göreli) | 1,00e-5 | Shockley denklemi, ikiye bölme | geçti |
| Köprü doğrultucu pozitif tepe | 8,544287 V | 8,543832 V | 5,33e-5 (göreli) | 2,00e-3 | Shockley denklemi, ikiye bölme | geçti |
| Köprü doğrultucu negatif yarı periyot tepesi | 8,544287 V | 8,543091 V | 1,40e-4 (göreli) | 2,00e-3 | Tam dalga doğrultma: \|v\| aynı tepe | geçti |
| Süzgeçli köprü doğrultucu: çıkış tepe değeri | 8,823843 V | 8,755222 V | 7,78e-3 (göreli) | 2,00e-2 | V_p − 2·V_D(I_yük) − R_kaynak·I_yük | geçti |
| Süzgeçli köprü doğrultucu: çıkışın dip değeri | 7,433121 V | 7,475195 V | 5,66e-3 (göreli) | 2,00e-2 | Üstel boşalma ile sinüsün kesişimi (sabit nokta yinelemesi) | geçti |
| Direnç ağı bölücü gerilimi | 2,307692 V | 2,307692 V | 0 (göreli) | 1,00e-12 | Paralel/seri direnç | geçti |
| DIP anahtar kapalı kontak | 4,99975 V | 4,99975 V | 0 (göreli) | 1,00e-12 | Bölücü: 50 mΩ kontak | geçti |
| DIP anahtar açık kontak | 4,999995e-6 V | 4,999995e-6 V | 0 (göreli) | 1,00e-9 | Bölücü: 1 GΩ kontak | geçti |
| Kodlayıcı A çıkışı (kapalı) | 2,499988e-5 V | 2,499988e-5 V | 0 (göreli) | 1,00e-9 | Bölücü | geçti |
| Kodlayıcı B çıkışı (açık) | 4,99995 V | 4,99995 V | 0 (göreli) | 1,00e-12 | Bölücü | geçti |
| Kodlayıcı butonu (basılı) | 2,499988e-5 V | 2,499988e-5 V | 0 (göreli) | 1,00e-9 | Bölücü | geçti |
| Pasif buzzer ses frekansı | 2000 Hz | 2000 Hz | 1,14e-16 (göreli) | 1,00e-3 | Sürme işaretinin frekansı | geçti |
| Pasif buzzer DC kaçak akımı | 5,000000e-7 A | 5,000000e-7 A | 0 (göreli) | 1,00e-9 | V / R_kaçak | geçti |
| PTC akımı (25 °C) | 0,05 A | 0,05 A | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(eğim·(T − T_geçiş)), üst sınırlı | geçti |
| PTC akımı (80 °C) | 0,05 A | 0,05 A | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(eğim·(T − T_geçiş)), üst sınırlı | geçti |
| PTC akımı (100 °C) | 0,00203811 A | 0,00203811 A | 0 (göreli) | 1,00e-9 | R = R₂₅·exp(eğim·(T − T_geçiş)), üst sınırlı | geçti |
| PTC akımı (200 °C) | 5,000000e-6 A | 5,000000e-6 A | 1,69e-16 (göreli) | 1,00e-9 | R = R₂₅·exp(eğim·(T − T_geçiş)), üst sınırlı | geçti |
| Fotodiyot çıkış gerilimi (0 lx) | 1,050000e-6 V | 1,050000e-6 V | 0 (mutlak) | 1,00e-9 | I = S·E + I_s (ters kutuplama) | geçti |
| Fotodiyot çıkış gerilimi (100 lx) | 0,07000105 V | 0,07000105 V | 0 (göreli) | 1,00e-6 | I = S·E + I_s (ters kutuplama) | geçti |
| Fotodiyot çıkış gerilimi (1000 lx) | 0,700001 V | 0,700001 V | 0 (göreli) | 1,00e-6 | I = S·E + I_s (ters kutuplama) | geçti |
| Fotodiyot açık devre gerilimi (1000 lx) | 0,3803699 V | 0,3803699 V | 0 (göreli) | 1,00e-7 | I_ph = I_s·(exp(V/nV_T) − 1) + V/R | geçti |
| Optokuplör kolektör akımı (CTR = %100) | 0,01164991 A | 0,01164848 A | 1,23e-4 (göreli) | 5,00e-4 | I_C = CTR·I_F | geçti |
| Optokuplör giriş akım dengesi | 0 A | 3,122502e-17 A | 3,12e-17 (mutlak) | 1,00e-12 | Yalıtım | geçti |
| JFET I_DSS (V_GS = 0, V_DS = 10 V) | 0,0033 A | 0,0033 A | 3,03e-12 (göreli) | 1,00e-9 | Shichman–Hodges | geçti |
| JFET kendinden kutuplama akımı | 9,323781e-4 A | 9,323781e-4 A | 1,76e-11 (göreli) | 1,00e-7 | Karesel yasa, ikiye bölme | geçti |
| Tristör kesim akımı | 1,199999e-7 A | 1,199999e-7 A | 0 (göreli) | 1,00e-6 | V / (R_kesim + R_yük) | geçti |
| Tristör iletim akımı | 0,109967 A | 0,109967 A | 4,03e-14 (göreli) | 1,00e-9 | (V − V_T0) / (R_yük + R_iletim) | geçti |
| Tristör kilitlenme (darbeden sonra akım) | 0,109967 A | 0,109967 A | 1,26e-16 (göreli) | 1,00e-6 | (V − V_T0) / (R_yük + R_iletim) | geçti |
| Tristör akımının en büyük kayıtlı değeri (tetikleme anı dahil) | 0,109967 A | 0,109967 A | 4,03e-14 (göreli) | 1,00e-6 | (V − V_T0) / (R_yük + R_iletim) | geçti |
| Triyak pozitif yarı periyot tepe akımı | 0,229931 A | 0,2299302 A | 3,50e-6 (göreli) | 2,00e-3 | (V_tepe − V_T0) / (R_yük + R_iletim) | geçti |
| Triyak negatif yarı periyot tepe akımı | -0,229931 A | -0,2299242 A | 2,96e-5 (göreli) | 2,00e-3 | İki yönlü iletim | geçti |
| Servo açısı (1 ms darbe) | -42,61832 ° | -42,61832 ° | 3,34e-13 (mutlak) | 2,00e-2 | Doğrusal eşleme: 0,5 ms → −90°, 2,4 ms → +90° | geçti |
| Servo ölçülen darbe genişliği (1 ms) | 0,00100014 s | 0,00100014 s | 1,73e-14 (göreli) | 1,00e-4 | Eşik geçişleri arası süre | geçti |
| Servo açısı (1.45 ms darbe) | 0,01326316 ° | 0,01326316 ° | 0 (mutlak) | 2,00e-2 | Doğrusal eşleme: 0,5 ms → −90°, 2,4 ms → +90° | geçti |
| Servo ölçülen darbe genişliği (1.45 ms) | 0,00145014 s | 0,00145014 s | 7,78e-15 (göreli) | 1,00e-4 | Eşik geçişleri arası süre | geçti |
| Servo açısı (2 ms darbe) | 52,11853 ° | 52,11853 ° | 2,27e-13 (mutlak) | 2,00e-2 | Doğrusal eşleme: 0,5 ms → −90°, 2,4 ms → +90° | geçti |
| Servo ölçülen darbe genişliği (2 ms) | 0,00200014 s | 0,00200014 s | 8,24e-15 (göreli) | 1,00e-4 | Eşik geçişleri arası süre | geçti |
| Servo dönüş süresi | 0,08338964 s | 0,08335723 s | 3,89e-4 (göreli) | 5,00e-3 | Δaçı / (600 °/s · V/4,8 V) | geçti |
| Servo hareket akımı | 0,2145833 A | 0,2145833 A | 1,29e-16 (göreli) | 1,00e-6 | (I_boşta + I_hareket)·V/V_anma | geçti |
| Servo boşta akımı | 0,00625 A | 0,00625 A | 0 (göreli) | 1,00e-6 | I_boşta·V/V_anma | geçti |
| Adım motoru mil açısı (8 tam adım) | 1,40625 ° | 1,402118 ° | 4,13e-3 (mutlak) | 1,00e-2 | Yarım adım = 360° / 4096 | geçti |
| Adım motoru yarım adım sayısı | 16 | 15,953 | 4,70e-2 (mutlak) | 1,00e-1 | Tam adım = 2 yarım adım | geçti |
| Adım motoru faz akımı | -0,1 A | -0,1 A | 2,78e-16 (göreli) | 1,00e-3 | V / R_bobin (L/R = 0,6 ms) | geçti |
| Adım motoru ters yön mil açısı | -1,40625 ° | -1,402118 ° | 4,13e-3 (mutlak) | 1,00e-2 | Ters dizi | geçti |
| LCD arka ışık akımı | 0,01905614 A | 0,01905614 A | 8,96e-14 (göreli) | 1,00e-7 | Shockley + Lambert W (100 Ω + 2 Ω seri) | geçti |
| Ultrasonik yankı genişliği (0.1 m) | 5,830904e-4 s | 5,830903e-4 s | 6,86e-8 (göreli) | 5,00e-3 | t = 2·d / c | geçti |
| Ultrasonik ölçülen mesafe (0.1 m) | 0,1 m | 0,1 m | 1,39e-16 (göreli) | 1,00e-9 | d = c·t / 2 | geçti |
| Ultrasonik yankı genişliği (0.5 m) | 0,002915452 s | 0,002915452 s | 1,37e-8 (göreli) | 5,00e-3 | t = 2·d / c | geçti |
| Ultrasonik ölçülen mesafe (0.5 m) | 0,5 m | 0,5 m | 2,22e-16 (göreli) | 1,00e-9 | d = c·t / 2 | geçti |
| Ultrasonik yankı genişliği (2 m) | 0,01166181 s | 0,01166181 s | 3,43e-9 (göreli) | 5,00e-3 | t = 2·d / c | geçti |
| Ultrasonik ölçülen mesafe (2 m) | 2 m | 2 m | 2,22e-16 (göreli) | 1,00e-9 | d = c·t / 2 | geçti |
| Ultrasonik zaman aşımı | 0,038 s | 0,038 s | 0 (göreli) | 1,00e-9 | Zaman aşımı parametresi | geçti |
| Hall çıkışı (alan yok) | 5 V | 5 V | 0 (göreli) | 1,00e-9 | Açık kollektör + çekme direnci | geçti |
| Hall çıkışı (B > B_OP) | 0,004995005 V | 0,004995005 V | 0 (göreli) | 1,00e-9 | Bölücü: 10 Ω iletim direnci | geçti |
| PIR çıkışı (hareket var, 10 kΩ yük) | 3 V | 3 V | 0 (göreli) | 1,00e-9 | Thévenin: 3,3 V / 1 kΩ | geçti |
| IR alıcı boşta çıkış | 4,854369 V | 4,854369 V | 1,83e-16 (göreli) | 1,00e-9 | İç çekme 30 kΩ, yük 1 MΩ | geçti |
| IR alıcı etkin çıkış | 0,009979442 V | 0,009979442 V | 1,74e-16 (göreli) | 1,00e-9 | İç çekme 30 kΩ, çıkış 60 Ω | geçti |
| Toprak nemi çıkışı (%0) | 2,79972 V | 2,79972 V | 1,59e-16 (göreli) | 1,00e-9 | Doğrusal ara değer, 1 kΩ çıkış direnci | geçti |
| Toprak nemi çıkışı (%50) | 1,9998 V | 1,9998 V | 0 (göreli) | 1,00e-9 | Doğrusal ara değer, 1 kΩ çıkış direnci | geçti |
| Toprak nemi çıkışı (%100) | 1,19988 V | 1,19988 V | 0 (göreli) | 1,00e-9 | Doğrusal ara değer, 1 kΩ çıkış direnci | geçti |

## models-families

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| Düzenleyici çıkış gerilimi (12 V giriş, 100 Ω yük) | 4,999 V | 4,999 V | 0 (göreli) | 1,00e-9 | Gerilim bölücü: 5 V, 0,02 Ω çıkış direnci | geçti |
| Düzenleyici giriş akımı | 0,05499 A | 0,05499 A | 7,06e-12 (göreli) | 1,00e-8 | Kirchhoff: I_giriş = I_yük + I_q | geçti |
| Düzenleyici düşüm bölgesi çıkışı (6 V giriş) | 3,9992 V | 3,9992 V | 2,22e-16 (göreli) | 1,00e-9 | V_giriş − düşüm, bölücü | geçti |
| Düzenleyici yük düzenlemesi (1 kΩ → 10 Ω) | 0,009880042 V | 0,009880042 V | 1,12e-13 (göreli) | 1,00e-6 | İki bölücü çözümünün farkı | geçti |
| Ayarlı düzenleyici çıkışı (R1 = 240 Ω, R2 = 720 Ω) | 5,036 V | 5,036 V | 8,14e-9 (göreli) | 2,00e-6 | LM317 çıkış bağıntısı | geçti |
| Ayarlı düzenleyici referansı (V_çıkış − V_ayar) | 1,25 V | 1,25 V | 8,20e-9 (göreli) | 2,00e-6 | Referans gerilimi | geçti |
| Ayarlı düzenleyici düşüm bölgesi (5 V giriş) | 3 V | 3 V | 2,03e-9 (göreli) | 1,00e-4 | V_giriş − düşüm | geçti |
| Sağlam sigorta: yük gerilimi (0,5 A) | 4,950495 V | 4,950495 V | 0 (göreli) | 1,00e-12 | Bölücü: 0,1 Ω sigorta, 10 Ω yük | geçti |
| Atmış sigorta: yük gerilimi | 3,000000e-7 V | 3,000000e-7 V | 0 (göreli) | 1,00e-9 | Bölücü: 1 GΩ açık sigorta | geçti |
| Sigorta erime süresi (5 A, I²t = 0,5 A²s) | 0,02083333 s | 0,0210048 s | 8,23e-3 (göreli) | 3,00e-2 | t = I²t / (i² − I_n²) | geçti |
| Açmış PPTC: yük gerilimi | 0,02997003 V | 0,02997003 V | 1,16e-16 (göreli) | 1,00e-9 | Bölücü: 10 kΩ açmış eleman | geçti |
| Darlington taban–yayıcı gerilimi (iki eklem) | 1,334561 V | 1,331545 V | 2,26e-3 (göreli) | 3,00e-2 | Shockley: V_BE1 + V_BE2 | geçti |
| IGBT doyma gerilimi (10 A, V_GE = 15 V) | 2 V | 2 V | 8,96e-14 (göreli) | 1,00e-3 | Model tanımı: anma noktasında V_CE(sat) | geçti |
| Çift yönlü kırpıcı simetrisi | -12,80552 V | -12,80552 V | 9,71e-16 (göreli) | 1,00e-6 | Simetrik yapı | geçti |
| Kristal seri rezonans frekansı | 1,000000e+6 Hz | 1,000000e+6 Hz | 0 (göreli) | 2,00e-7 | f_s = 1/(2π√(L₁C₁)) | geçti |
| Kristal seri rezonansta bölücü çıkışı | 0,02912621 V | 0,0291262 V | 4,19e-7 (göreli) | 1,00e-4 | R₁/(R_s + R₁) | geçti |
| Kristal paralel rezonans frekansı | 1,001998e+6 Hz | 1,001998e+6 Hz | 0 (göreli) | 2,00e-7 | f_p = f_s·√(1 + C₁/C₀) | geçti |
| Kristal paralel rezonans empedansı | 3,363917e+7 Ω | 3,363919e+7 Ω | 4,46e-7 (göreli) | 2,00e-2 | R_p ≈ 1/(ω²·C₀²·R₁) | geçti |
| Hoparlör DC gerilimi (8 Ω, 2 Ω seri) | 3,2 V | 3,2 V | 0 (göreli) | 1,00e-12 | Bölücü | geçti |
| Hoparlör akımının kurulması (t = τ) | 3,494304 V | 3,4943 V | 9,43e-7 (göreli) | 2,00e-3 | R–L üstel yanıtı | geçti |
| Tek karşılaştırıcı yüksek çıkış (çekme direnci) | 5 V | 5 V | 1,21e-8 (göreli) | 1,00e-3 | Açık toplayıcı: V_CC | geçti |
| Tek karşılaştırıcı alçak çıkış | 0,02982107 V | 0,02983061 V | 3,20e-4 (göreli) | 2,00e-2 | Bölücü: 60 Ω doyma, 10 kΩ çekme | geçti |
| 556 birinci hücre frekansı (100 nF) | 679,5784 Hz | 679,6023 Hz | 3,51e-5 (göreli) | 2,00e-3 | Kesin çözüm: t_H = (RA + RB)·C·ln 2, t_L boşaltma direnci (10 Ω) dahil | geçti |
| 556 ikinci hücre frekansı (47 nF) | 1445,911 Hz | 1446,497 Hz | 4,05e-4 (göreli) | 2,00e-3 | Kesin çözüm: t_H = (RA + RB)·C·ln 2, t_L boşaltma direnci (10 Ω) dahil | geçti |
| 556 birinci hücre frekansı (ders kitabı formülü) | 685,7143 Hz | 679,6023 Hz | 8,91e-3 (göreli) | 2,00e-2 | f ≈ 1,44/((RA + 2·RB)·C) | geçti |
| 556 hücre frekanslarının oranı | 2,12766 | 2,128447 | 3,70e-4 (göreli) | 2,00e-3 | f₂/f₁ = C₁/C₂ | geçti |
| Analog anahtar iletimde: yük gerilimi | 2,666667 V | 2,666667 V | 0 (göreli) | 1,00e-9 | Bölücü: R_on = 125 Ω, 1 kΩ yük | geçti |
| Analog anahtar kesimde: yük gerilimi | 3,000000e-7 V | 3,000000e-7 V | 0 (göreli) | 1,00e-6 | Bölücü: kaçak direnci 10 GΩ | geçti |
| Analog anahtar: ikinci kanal bağımsız | 2,666667 V | 2,666667 V | 0 (göreli) | 1,00e-9 | Bölücü | geçti |
| 8 kanallı çoklayıcı: adres 0 | 0,499376 V | 0,499376 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 1 | 0,9987517 V | 0,9987517 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 2 | 1,498127 V | 1,498127 V | 1,48e-16 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 3 | 1,997503 V | 1,997503 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 4 | 2,496879 V | 2,496879 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 5 | 2,996255 V | 2,996255 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 6 | 3,49563 V | 3,49563 V | 2,54e-16 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| 8 kanallı çoklayıcı: adres 7 | 3,995006 V | 3,995006 V | 0 (göreli) | 1,00e-9 | Millman: seçilen kanal R_on, diğerleri kaçak | geçti |
| Çift çoklayıcı: adres 2, birinci bölüm | 0,9876543 V | 0,9876543 V | 1,12e-16 (göreli) | 1,00e-9 | Bölücü | geçti |
| Çift çoklayıcı: adres 2, ikinci bölüm | 1,975309 V | 1,975309 V | 1,12e-16 (göreli) | 1,00e-9 | Bölücü | geçti |
| Üçlü çoklayıcı: seçme alçak (kanal 0) | 0,9876544 V | 0,9876544 V | 0 (göreli) | 1,00e-9 | Millman | geçti |
| Üçlü çoklayıcı: seçme yüksek (kanal 1) | 3,950617 V | 3,950617 V | 0 (göreli) | 1,00e-9 | Millman | geçti |
| Enstrümantasyon yükselteci çıkışı (R_G = 499 Ω, 10 mV fark) | 0,99998 V | 0,9999697 V | 1,03e-5 (göreli) | 1,00e-3 | G = 1 + 2·R_f/R_G = 100 | geçti |
| Enstrümantasyon yükselteci, R_G açık (G = 1) | 0,4 V | 0,3999999 V | 3,01e-7 (göreli) | 1,00e-4 | G = 1 | geçti |
| Enstrümantasyon yükselteci, REF = 1 V | 1,217996 V | 1,217996 V | 3,99e-7 (göreli) | 1,00e-3 | V_çıkış = V_REF + G·ΔV | geçti |
| Enstrümantasyon yükselteci ortak kip (3 V, fark 0) | 0 V | 2,249999e-9 V | 2,25e-9 (mutlak) | 1,00e-4 | Ortak kip bastırma (ideal direnç eşleşmesi) | geçti |
| DIP anahtar: doğru durumdaki kontak sayısı | 10 kontak | 10 kontak | 0 (mutlak) | 0 | Bölücü: 10 mΩ kapalı, 1 GΩ açık | geçti |
| DPDT konum a: birinci kutup a ucu | 4,99995 V | 4,99995 V | 1,78e-16 (göreli) | 1,00e-12 | Bölücü | geçti |
| DPDT konum a: ikinci kutup a ucu | 4,99995 V | 4,99995 V | 1,78e-16 (göreli) | 1,00e-12 | Bölücü | geçti |
| DPDT konum b: birinci kutup b ucu | 4,99995 V | 4,99995 V | 1,78e-16 (göreli) | 1,00e-12 | Bölücü | geçti |
| DPDT konum b: ikinci kutup b ucu | 4,99995 V | 4,99995 V | 1,78e-16 (göreli) | 1,00e-12 | Bölücü | geçti |
| DPST kapalı: birinci kutup | 4,99995 V | 4,99995 V | 0 (göreli) | 1,00e-12 | Bölücü | geçti |
| DPST kapalı: ikinci kutup | 4,99995 V | 4,99995 V | 0 (göreli) | 1,00e-12 | Bölücü | geçti |
| Çift diyot: anma akımında ileri gerilim | 0,32 V | 0,32 V | 0 (göreli) | 1,00e-9 | Model tanımı: (V_F, I_F) noktası | geçti |
| Çift diyot: ters yönde doyma akımı | -7,054408e-8 A | -7,054408e-8 A | 0 (göreli) | 1,00e-6 | Shockley: I = −I_S (V ≪ −V_T) | geçti |
| Direnç ağı: 9. direnç bölücüsü | 3,284672 V | 3,284672 V | 0 (göreli) | 1,00e-12 | Gerilim bölücü | geçti |
| Direnç ağı: 11. direnç bölücüsü | 3,503185 V | 3,503185 V | 0 (göreli) | 1,00e-12 | Gerilim bölücü | geçti |
| Direnç ağı: 13. direnç bölücüsü | 3,672316 V | 3,672316 V | 1,21e-16 (göreli) | 1,00e-12 | Gerilim bölücü | geçti |
| Direnç dizisi: 3. direnç bölücüsü | 3 V | 3 V | 0 (göreli) | 1,00e-12 | Gerilim bölücü | geçti |
| Direnç ağı: ortak uç akımı | 9,659207e-4 A | 9,659207e-4 A | 1,12e-16 (göreli) | 1,00e-12 | Kirchhoff akım yasası | geçti |

## models-negative-regulators

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| L79xx çıkışı (−12 V giriş, 100 Ω yük) | -4,996652 V | -4,996652 V | 1,78e-16 (göreli) | 1,00e-9 | Bölücü: −5 V, 0,067 Ω çıkış direnci | geçti |
| L79xx giriş bacağından çıkan akım | 0,05296652 A | 0,05296652 A | 4,13e-12 (göreli) | 1,00e-8 | Kirchhoff: I_giriş = I_yük + I_q | geçti |
| L79xx düşüm bölgesi (−6 V giriş) | -4,59692 V | -4,59692 V | 1,93e-16 (göreli) | 1,00e-9 | −(\|V_giriş\| − düşüm), bölücü | geçti |
| Ayna simetrisi: çıkış (pozitif ↔ negatif) | -11,97452 V | -11,97452 V | 0 (göreli) | 1,00e-12 | Doğrusal devrenin işaret simetrisi | geçti |
| Ayna simetrisi: giriş akımı | -0,2577771 A | -0,2577771 A | 0 (göreli) | 1,00e-10 | Doğrusal devrenin işaret simetrisi | geçti |
| L79xx yük düzenlemesi (1 kΩ → 5 Ω) | -0,06577909 V | -0,06577909 V | 1,35e-14 (göreli) | 1,00e-6 | İki bölücü çözümünün farkı | geçti |
| LM337 çıkışı (R1 = 120 Ω, R2 = 360 Ω) | -5,0234 V | -5,0234 V | 1,23e-8 (göreli) | 2,00e-6 | TI LM337 çıkış bağıntısı | geçti |
| LM337 referansı (V_çıkış − V_ayar) | -1,25 V | -1,25 V | 1,24e-8 (göreli) | 2,00e-6 | V_REF = −1,25 V (tipik) | geçti |
| LM337 düşüm bölgesi (−6 V giriş) | -3,5 V | -3,5 V | 3,07e-9 (göreli) | 1,00e-4 | −(\|V_giriş\| − düşüm) | geçti |

## timers

| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |
|---|---:|---:|---:|---:|---|---|
| 74hc123 darbe süresi | 4,500000e-5 s | 4,609800e-5 s | 2,44e-2 (göreli) | 3,00e-2 | t = 0.45·R·C | geçti |
| 74ls123 darbe süresi | 3,700000e-5 s | 3,809800e-5 s | 2,97e-2 (göreli) | 3,00e-2 | t = 0.37·R·C | geçti |
| CD14538 darbe süresi | 1,000000e-4 s | 1,019536e-4 s | 1,95e-2 (göreli) | 3,00e-2 | TI SCHS093: T = R·C | geçti |
| CD4046 VCO, VCO_IN = 0 V | 9689,922 Hz | 9760,892 Hz | 7,32e-3 (göreli) | 3,00e-2 | f = 1/(R2·C) + VCO_IN/(V_DD·R1·C) | geçti |
| CD4046 VCO, VCO_IN = 2.5 V | 58139,53 Hz | 58287,93 Hz | 2,55e-3 (göreli) | 3,00e-2 | f = 1/(R2·C) + VCO_IN/(V_DD·R1·C) | geçti |
| CD4046 VCO, VCO_IN = 5 V | 106589,1 Hz | 106720,1 Hz | 1,23e-3 (göreli) | 3,00e-2 | f = 1/(R2·C) + VCO_IN/(V_DD·R1·C) | geçti |
| CD4047 OSC periyodu | 2,200000e-5 s | 2,230799e-5 s | 1,40e-2 (göreli) | 4,00e-2 | TI SCHS044: 2,2·R·C | geçti |
| CD4047 Q periyodu | 4,400000e-5 s | 4,461598e-5 s | 1,40e-2 (göreli) | 4,00e-2 | TI SCHS044: 4,4·R·C | geçti |
| CD4047 tek atım | 2,480000e-5 s | 2,525931e-5 s | 1,85e-2 (göreli) | 4,00e-2 | TI SCHS044: 2,48·R·C | geçti |
| CD4541 gecikmesi (2^7 çevrim) | 5,888000e-4 s | 5,981282e-4 s | 1,58e-2 (göreli) | 5,00e-2 | TI SCHS085: 2,3·R·C | geçti |
