# Başarım Raporu (PERFORMANCE_REPORT)

Bu dosya `npm run bench` (benchmarks/run-benchmarks.ts) tarafından ÜRETİLİR; tablodaki tüm değerler bu makinede
gerçekten ölçülmüştür. Ham veriler: `reports/benchmarks.json`. Değerler makineye ve o andaki sistem yüküne bağlıdır;
başka bir bilgisayarda yeniden üretmek için komutu yeniden çalıştırın.

## Ölçüm ortamı

- İşlemci: 12th Gen Intel(R) Core(TM) i5-12400 (12 mantıksal çekirdek)
- Bellek: 7,33 GB
- İşletim sistemi: Windows_NT 10.0.19045 (x64)
- Node.js: v24.23.0; V8 13.6.233.17-node.66
- Ekran kartı: kullanılmaz (motor yalnızca CPU üzerinde çalışır; ayrı ekran kartı gerekmez)
- Ölçüm sırasında makine başka uygulamalar tarafından da kullanılıyordu (okul laboratuvarı bilgisayarı); süreler bu nedenle üst sınır niteliğindedir.

## Yöntem

- Her (devre, boyut) çifti ayrı bir Node sürecinde 5 kez koşturulur. "İlk koşu" JIT ısınması dahil süredir; "medyan" 5 koşunun ortancasıdır.
- Süre: `loadProject` + derleme + analiz dahil duvar saati süresi (devre üretimi hariç).
- CPU: `process.cpuUsage()` farkı (kullanıcı + sistem), tüm süreç için. Motor hesabı tek iş parçacığında yapar; "CPU/duvar" oranı %100 değerini aşabilir, çünkü V8 derleme (JIT) ve çöp toplama yardımcı iş parçacıkları da süreç CPU süresine dahildir.
- Tepe RAM: işletim sisteminin bildirdiği sürecin en büyük çalışma kümesi (`process.resourceUsage().maxRSS`), Node çalışma zamanı dahil. "Taban" aynı sürecin devre kurulmadan önceki RSS değeridir. "Yığın artışı" bir koşunun JS yığınındaki net artışıdır.
- Sayısal hata: motor çıktısının, motordan BAĞIMSIZ referansla (analitik formül veya skaler kök bulma) karşılaştırması.
- İş parçacığı: ölçümler ana iş parçacığında alınmıştır; işçi (worker) yürütmesi aynı çözücüyü kullanır, yalnızca ileti aktarım yükü eklenir.

## Doğrusal DC — direnç merdiveni

Referans: eşdeğer direnç yinelemesi (analitik). Hata ölçütü: düğüm gerilimlerinde en büyük göreli hata.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 10 | 6 | 16 | yoğun LU | 10,9 | 2,8 | 0,0 | %0 | 65 → 66 | 2,3 | 2 | 1 çözüm | 356 | 5.38e-16 | completed |
| 50 | 26 | 76 | yoğun LU | 12,6 | 3,5 | 15,0 | %428 | 65 → 68 | 3,7 | 2 | 1 çözüm | 285 | 2.86e-14 | completed |
| 100 | 51 | 151 | seyrek LU | 14,9 | 6,5 | 16,0 | %244 | 66 → 70 | 4,5 | 2 | 1 çözüm | 153 | 7.63e-14 | completed |
| 500 | 251 | 751 | seyrek LU | 36,3 | 19,9 | 31,0 | %155 | 65 → 87 | 3,5 | 2 | 1 çözüm | 50 | 4.24e-13 | completed |
| 1000 | 501 | 1501 | seyrek LU | 52,7 | 43,3 | 109,0 | %252 | 65 → 100 | 17,4 | 2 | 1 çözüm | 23 | 8.37e-13 | completed |

## Doğrusal olmayan DC — LED + direnç kolları

Referans: Shockley denklemlerinin iç içe ikiye bölme çözümü. Hata ölçütü: ortak düğüm geriliminde göreli hata.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 10 | 10 | 28 | yoğun LU | 12,0 | 3,4 | 0,0 | %0 | 65 → 67 | 2,8 | 14 | 1 çözüm | 292 | 2.31e-14 | completed |
| 50 | 50 | 148 | seyrek LU | 18,1 | 6,5 | 30,0 | %464 | 65 → 69 | 4,1 | 14 | 1 çözüm | 155 | 1.45e-13 | completed |
| 100 | 100 | 298 | seyrek LU | 33,4 | 9,5 | 31,0 | %327 | 65 → 73 | 3,5 | 14 | 1 çözüm | 106 | 3.10e-13 | completed |
| 500 | 500 | 1498 | seyrek LU | 47,9 | 37,2 | 79,0 | %212 | 65 → 92 | 11,2 | 13 | 1 çözüm | 27 | 1.06e-12 | completed |
| 1000 | 1000 | 2998 | seyrek LU | 70,8 | 49,9 | 78,0 | %156 | 66 → 118 | 16,8 | 13 | 1 çözüm | 20 | 4.72e-12 | completed |

## Geçici durum — tamponlu RC kaskadı (basamak yanıtı, 5τ)

Referans: Erlang basamak yanıtı (analitik). Hata ölçütü: kat çıkışlarında en büyük mutlak hata (1 V basamak).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 12 | 11 | 25 | yoğun LU | 17,5 | 10,1 | 16,0 | %159 | 66 → 69 | 2,0 | 424 | 211 adım (0 ret) | 20928 | 1.70e-5 | completed |
| 51 | 50 | 116 | seyrek LU | 25,9 | 21,6 | 78,0 | %361 | 65 → 79 | 1,9 | 424 | 211 adım (0 ret) | 9768 | 1.70e-5 | completed |
| 102 | 101 | 235 | seyrek LU | 34,0 | 34,4 | 47,0 | %137 | 65 → 80 | 2,8 | 424 | 211 adım (0 ret) | 6142 | 1.70e-5 | completed |
| 501 | 500 | 1166 | seyrek LU | 88,5 | 73,1 | 172,0 | %235 | 66 → 101 | 16,2 | 424 | 211 adım (0 ret) | 2887 | 1.70e-5 | completed |
| 1002 | 1001 | 2335 | seyrek LU | 146,9 | 118,2 | 266,0 | %225 | 65 → 137 | 27,8 | 424 | 211 adım (0 ret) | 1785 | 1.70e-5 | completed |

## AC — tamponlu RC kaskadı (10 Hz–100 kHz, 101 nokta)

Referans: H_k(f) = (1 + j2πfτ)^(−k) (analitik). Hata ölçütü: kat çıkışlarında en büyük karmaşık hata |H − H_ref|.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 12 | 11 | 25 | yoğun LU | 23,4 | 12,7 | 15,0 | %118 | 66 → 68 | 1,5 | 2 | 101 frekans noktası | 7941 | 5.58e-16 | completed |
| 51 | 50 | 116 | seyrek LU | 22,8 | 14,7 | 47,0 | %319 | 65 → 75 | 3,8 | 2 | 101 frekans noktası | 6859 | 7.71e-16 | completed |
| 102 | 101 | 235 | seyrek LU | 28,7 | 22,9 | 32,0 | %140 | 65 → 79 | 3,2 | 2 | 101 frekans noktası | 4412 | 7.71e-16 | completed |
| 501 | 500 | 1166 | seyrek LU | 77,7 | 59,7 | 156,0 | %261 | 65 → 101 | 13,6 | 2 | 101 frekans noktası | 1691 | 7.71e-16 | completed |
| 1002 | 1001 | 2335 | seyrek LU | 131,4 | 112,1 | 219,0 | %195 | 65 → 139 | 7,4 | 2 | 101 frekans noktası | 901 | 7.71e-16 | completed |

## Sayısal — evirici zinciri (1 MHz saat, 30 µs)

Referans: kenar zamanı = saat kenarı + k·t_pd. Hata ölçütü: son kapı çıkış kenarlarında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 11 | 32 | 0 | — | 17,7 | 5,4 | 15,0 | %280 | 65 → 68 | 3,0 | 661 | 549 kapı olayı (yaklaşık) | 102554 | 3.39e-21 | completed |
| 51 | 152 | 0 | — | 18,0 | 10,6 | 0,0 | %0 | 65 → 71 | 5,3 | 3061 | 2989 kapı olayı (yaklaşık) | 281124 | 3.39e-21 | completed |
| 101 | 302 | 0 | — | 21,3 | 12,2 | 47,0 | %386 | 65 → 75 | 3,1 | 6061 | 6039 kapı olayı (yaklaşık) | 496355 | 3.39e-21 | completed |
| 501 | 1502 | 0 | — | 55,9 | 35,8 | 62,0 | %173 | 65 → 97 | 11,9 | 29065 | 30439 kapı olayı (yaklaşık) | 849625 | 3.39e-21 | completed |
| 1001 | 3002 | 0 | — | 93,9 | 77,4 | 188,0 | %243 | 65 → 127 | 19,7 | 55570 | 60939 kapı olayı (yaklaşık) | 787152 | 3.39e-21 | completed |

## Karma sinyal — Arduino Uno + LED (50 ms, 16 MHz)

Referans: komut çevrim sayımı. Hata ölçütü: D13 tersleme aralığında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 4 | 28 | 36 | yoğun LU | 133,4 | 141,9 | 343,0 | %242 | 65 → 82 | 4,8 | 14387 | 5467 adım (0 ret) | 5640508 | 4.45e-18 | completed |

## Saf sayısal — Arduino Uno + mantık sondası (200 ms, 16 MHz)

Referans: komut çevrim sayımı. Hata ölçütü: D13 tersleme aralığında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 2 | 28 | 0 | — | 52,7 | 48,2 | 78,0 | %162 | 65 → 72 | 2,6 | 10806 | 3200321 işlemci çevrimi | 66413373 | 1.64e-17 | completed (warning:CONN_NO_GROUND, warning:DIG_FLOATING_INPUT) |

## Özet

- 1002 bileşenli (1001 bilinmeyenli) geçici durum devresinde saniyede yaklaşık 1785 zaman adımı çözülür.
- ATmega328P emülasyonu (analog devreyle karma analiz, 20 µs eşzamanlama): 5,64 milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ 0,353.
- ATmega328P emülasyonu (saf sayısal analiz): 66,41 milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ 4,151.
- 27 ölçüm koşusunun tamamı "completed" durumuyla bitti.
- Toplam ölçüm süresi: 15,7 s.

## Sınırlar ve notlar

- Ölçümler tek makinede, tek oturumda alınmıştır; istatistiksel güven aralığı verilmez.
- Devreler sentetiktir (bağımsız referansı olan düzenli yapılar); gerçek kullanıcı devrelerinin seyreklik yapısı farklı olabilir.
- 1000 bileşenin üzerindeki devreler ölçülmemiştir. Varsayılan güvenlik sınırları: 20 000 bileşen, 60 000 bilinmeyen (`DEFAULT_LIMITS`).
- Varsayılan kaynak sınırları (zaman adımı, duvar saati, dalga biçimi belleği, olay ve işlemci çevrimi sayısı) geçersiz veya aşırı büyük devrelerin uygulamayı dondurmasını önler; ayrıntı: API_REFERENCE.md.
