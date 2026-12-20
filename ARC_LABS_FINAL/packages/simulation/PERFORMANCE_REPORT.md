# Başarım Raporu (PERFORMANCE_REPORT)

Bu dosya `npm run bench` (benchmarks/run-benchmarks.ts) tarafından ÜRETİLİR; tablodaki tüm değerler bu makinede
gerçekten ölçülmüştür. Ham veriler: `reports/benchmarks.json`. Değerler makineye ve o andaki sistem yüküne bağlıdır;
başka bir bilgisayarda yeniden üretmek için komutu yeniden çalıştırın.

## Ölçüm ortamı

- İşlemci: Intel(R) Core(TM) 7 240H (16 mantıksal çekirdek)
- Bellek: 23,64 GB
- İşletim sistemi: Windows_NT 10.0.26300 (x64)
- Node.js: v24.16.0; V8 13.6.233.17-node.49
- Ekran kartı: kullanılmaz (motor yalnızca CPU üzerinde çalışır; ayrı ekran kartı gerekmez)
- Ölçüm sırasında makine başka uygulamalar tarafından da kullanılıyordu (okul laboratuvarı bilgisayarı); süreler bu nedenle üst sınır niteliğindedir.

## Yöntem

- Her (devre, boyut) çifti ayrı bir Node sürecinde 3 kez koşturulur. "İlk koşu" JIT ısınması dahil süredir; "medyan" 3 koşunun ortancasıdır.
- Süre: `loadProject` + derleme + analiz dahil duvar saati süresi (devre üretimi hariç).
- CPU: `process.cpuUsage()` farkı (kullanıcı + sistem), tüm süreç için. Motor hesabı tek iş parçacığında yapar; "CPU/duvar" oranı %100 değerini aşabilir, çünkü V8 derleme (JIT) ve çöp toplama yardımcı iş parçacıkları da süreç CPU süresine dahildir.
- Tepe RAM: işletim sisteminin bildirdiği sürecin en büyük çalışma kümesi (`process.resourceUsage().maxRSS`), Node çalışma zamanı dahil. "Taban" aynı sürecin devre kurulmadan önceki RSS değeridir. "Yığın artışı" bir koşunun JS yığınındaki net artışıdır.
- Sayısal hata: motor çıktısının, motordan BAĞIMSIZ referansla (analitik formül veya skaler kök bulma) karşılaştırması.
- İş parçacığı: ölçümler ana iş parçacığında alınmıştır; işçi (worker) yürütmesi aynı çözücüyü kullanır, yalnızca ileti aktarım yükü eklenir.

## Doğrusal DC — direnç merdiveni

Referans: eşdeğer direnç yinelemesi (analitik). Hata ölçütü: düğüm gerilimlerinde en büyük göreli hata.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 10 | 6 | 16 | yoğun LU | 8,7 | 2,1 | 0,0 | %0 | 74 → 77 | 3,5 | 2 | 1 çözüm | 467 | 5.38e-16 | completed |
| 50 | 26 | 76 | yoğun LU | 10,0 | 3,3 | 0,0 | %0 | 73 → 78 | 5,0 | 2 | 1 çözüm | 301 | 2.86e-14 | completed |
| 100 | 51 | 151 | seyrek LU | 11,2 | 4,4 | 16,0 | %363 | 75 → 81 | 6,6 | 2 | 1 çözüm | 227 | 7.63e-14 | completed |
| 500 | 251 | 751 | seyrek LU | 23,0 | 14,1 | 46,0 | %326 | 75 → 89 | 5,9 | 2 | 1 çözüm | 71 | 4.24e-13 | completed |
| 1000 | 501 | 1501 | seyrek LU | 34,9 | 27,3 | 62,0 | %227 | 74 → 109 | 9,7 | 2 | 1 çözüm | 37 | 8.37e-13 | completed |

## Doğrusal olmayan DC — LED + direnç kolları

Referans: Shockley denklemlerinin iç içe ikiye bölme çözümü. Hata ölçütü: ortak düğüm geriliminde göreli hata.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 10 | 10 | 28 | yoğun LU | 9,4 | 2,7 | 0,0 | %0 | 74 → 76 | 3,6 | 14 | 1 çözüm | 366 | 2.31e-14 | completed |
| 50 | 50 | 148 | seyrek LU | 12,4 | 4,9 | 16,0 | %324 | 74 → 82 | 6,3 | 14 | 1 çözüm | 202 | 1.45e-13 | completed |
| 100 | 100 | 298 | seyrek LU | 15,7 | 6,9 | 15,0 | %217 | 73 → 80 | 1,7 | 14 | 1 çözüm | 145 | 3.10e-13 | completed |
| 500 | 500 | 1498 | seyrek LU | 30,6 | 21,8 | 32,0 | %147 | 75 → 99 | 9,8 | 13 | 1 çözüm | 46 | 1.06e-12 | completed |
| 1000 | 1000 | 2998 | seyrek LU | 42,8 | 36,6 | 47,0 | %128 | 74 → 111 | 11,4 | 13 | 1 çözüm | 27 | 4.72e-12 | completed |

## Geçici durum — tamponlu RC kaskadı (basamak yanıtı, 5τ)

Referans: Erlang basamak yanıtı (analitik). Hata ölçütü: kat çıkışlarında en büyük mutlak hata (1 V basamak).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 12 | 11 | 25 | yoğun LU | 13,4 | 7,4 | 15,0 | %202 | 75 → 84 | 6,9 | 424 | 211 adım (0 ret) | 28477 | 1.70e-5 | completed |
| 51 | 50 | 116 | seyrek LU | 18,9 | 15,1 | 16,0 | %106 | 75 → 87 | 2,7 | 424 | 211 adım (0 ret) | 13953 | 1.70e-5 | completed |
| 102 | 101 | 235 | seyrek LU | 23,6 | 23,1 | 31,0 | %134 | 74 → 88 | 6,7 | 424 | 211 adım (0 ret) | 9124 | 1.70e-5 | completed |
| 501 | 500 | 1166 | seyrek LU | 48,2 | 44,0 | 92,0 | %209 | 74 → 109 | 9,5 | 424 | 211 adım (0 ret) | 4798 | 1.70e-5 | completed |
| 1002 | 1001 | 2335 | seyrek LU | 74,0 | 74,0 | 125,0 | %169 | 74 → 112 | 16,2 | 424 | 211 adım (0 ret) | 2852 | 1.70e-5 | completed |

## AC — tamponlu RC kaskadı (10 Hz–100 kHz, 101 nokta)

Referans: H_k(f) = (1 + j2πfτ)^(−k) (analitik). Hata ölçütü: kat çıkışlarında en büyük karmaşık hata |H − H_ref|.

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 12 | 11 | 25 | yoğun LU | 11,6 | 6,3 | 0,0 | %0 | 74 → 83 | 6,5 | 2 | 101 frekans noktası | 16150 | 5.58e-16 | completed |
| 51 | 50 | 116 | seyrek LU | 17,2 | 13,7 | 31,0 | %227 | 75 → 86 | 3,0 | 2 | 101 frekans noktası | 7385 | 7.71e-16 | completed |
| 102 | 101 | 235 | seyrek LU | 22,4 | 16,4 | 16,0 | %97 | 73 → 87 | 4,3 | 2 | 101 frekans noktası | 6154 | 7.71e-16 | completed |
| 501 | 500 | 1166 | seyrek LU | 54,1 | 45,0 | 78,0 | %173 | 73 → 108 | 11,2 | 2 | 101 frekans noktası | 2246 | 7.71e-16 | completed |
| 1002 | 1001 | 2335 | seyrek LU | 86,0 | 72,3 | 218,0 | %301 | 75 → 114 | 15,2 | 2 | 101 frekans noktası | 1397 | 7.71e-16 | completed |

## Sayısal — evirici zinciri (1 MHz saat, 30 µs)

Referans: kenar zamanı = saat kenarı + k·t_pd. Hata ölçütü: son kapı çıkış kenarlarında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 11 | 32 | 0 | — | 9,2 | 2,9 | 0,0 | %0 | 73 → 77 | 3,5 | 661 | 549 kapı olayı (yaklaşık) | 188317 | 3.39e-21 | completed |
| 51 | 152 | 0 | — | 12,4 | 8,2 | 15,0 | %183 | 73 → 81 | 6,6 | 3061 | 2989 kapı olayı (yaklaşık) | 363709 | 3.39e-21 | completed |
| 101 | 302 | 0 | — | 15,5 | 8,0 | 46,0 | %575 | 75 → 83 | 4,0 | 6061 | 6039 kapı olayı (yaklaşık) | 755394 | 3.39e-21 | completed |
| 501 | 1502 | 0 | — | 35,3 | 23,7 | 32,0 | %135 | 75 → 104 | 13,1 | 29065 | 30439 kapı olayı (yaklaşık) | 1285637 | 3.39e-21 | completed |
| 1001 | 3002 | 0 | — | 56,2 | 48,3 | 187,0 | %387 | 75 → 119 | 21,8 | 55570 | 60939 kapı olayı (yaklaşık) | 1262550 | 3.39e-21 | completed |

## Karma sinyal — Arduino Uno + LED (50 ms, 16 MHz)

Referans: komut çevrim sayımı. Hata ölçütü: D13 tersleme aralığında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 4 | 28 | 36 | yoğun LU | 81,2 | 81,2 | 141,0 | %174 | 73 → 89 | 6,0 | 14387 | 5467 adım (0 ret) | 9857178 | 4.45e-18 | completed |

## Saf sayısal — Arduino Uno + mantık sondası (200 ms, 16 MHz)

Referans: komut çevrim sayımı. Hata ölçütü: D13 tersleme aralığında en büyük zaman hatası (s).

| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|
| 2 | 28 | 0 | — | 41,1 | 31,8 | 62,0 | %195 | 74 → 85 | 7,1 | 10806 | 3200321 işlemci çevrimi | 100541329 | 1.64e-17 | completed (warning:CONN_NO_GROUND, warning:DIG_FLOATING_INPUT) |

## Özet

- 1002 bileşenli (1001 bilinmeyenli) geçici durum devresinde saniyede yaklaşık 2852 zaman adımı çözülür.
- ATmega328P emülasyonu (analog devreyle karma analiz, 20 µs eşzamanlama): 9,86 milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ 0,616.
- ATmega328P emülasyonu (saf sayısal analiz): 100,54 milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ 6,284.
- 27 ölçüm koşusunun tamamı "completed" durumuyla bitti.
- Toplam ölçüm süresi: 9,8 s.

## Sınırlar ve notlar

- Ölçümler tek makinede, tek oturumda alınmıştır; istatistiksel güven aralığı verilmez.
- Devreler sentetiktir (bağımsız referansı olan düzenli yapılar); gerçek kullanıcı devrelerinin seyreklik yapısı farklı olabilir.
- 1000 bileşenin üzerindeki devreler ölçülmemiştir. Varsayılan güvenlik sınırları: 20 000 bileşen, 60 000 bilinmeyen (`DEFAULT_LIMITS`).
- Varsayılan kaynak sınırları (zaman adımı, duvar saati, dalga biçimi belleği, olay ve işlemci çevrimi sayısı) geçersiz veya aşırı büyük devrelerin uygulamayı dondurmasını önler; ayrıntı: API_REFERENCE.md.
