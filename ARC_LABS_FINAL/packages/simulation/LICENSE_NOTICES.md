# Lisans Bildirimleri (LICENSE_NOTICES)

> **NOTREDA Labs için nihai lisans SEÇİLMEMİŞTİR.** `package.json` içinde `"license": "UNLICENSED"` ve `"private": true` vardır;
> bu bir açık kaynak lisansı değildir, "henüz lisans verilmedi" anlamındadır. Ticari veya açık kaynak lisans kararı yetkiliye aittir.
> Bu belge hukuki görüş değildir; dağıtımdan önce bağımlılık lisans metinleri yeniden doğrulanmalıdır.

Lisans bilgileri, kurulu paketlerin kendi `package.json` / `LICENSE` dosyalarından ve `package-lock.json` (lockfileVersion 3)
kayıtlarından okunmuştur. Sürümler kilit dosyasıyla sabitlenmiştir.

## 1. Çalışma zamanı bağımlılığı (dağıtılan `dist/` paketiyle birlikte gerekir)

| Paket | Sürüm | Lisans | Telif | Kullanım |
|---|---|---|---|---|
| `avr8js` | 0.21.1 | MIT | © 2019–2025 Uri Shaked | ATmega328P işlemci ve çevre birimi emülasyonu (`src/microcontrollers`) |

**Yükümlülük (MIT):** yazılımın kopyalarında veya önemli bölümlerinde telif bildirimi ve izin metni yer almalıdır. NOTREDA Labs
dağıtımında `avr8js` lisans metni (`node_modules/avr8js/LICENSE`) üçüncü taraf bildirimlerine eklenmelidir. Başka çalışma zamanı
bağımlılığı yoktur (`avr8js`'in kendi bağımlılığı yoktur).

## 2. Geliştirme bağımlılıkları (dağıtılan pakete dahil DEĞİLDİR)

| Paket | Sürüm | Lisans | Kullanım |
|---|---|---|---|
| `typescript` | 7.0.2 | Apache-2.0 | derleyici / tip denetimi |
| `vite` | 8.4.1 | MIT | sınama uygulaması derlemesi ve geliştirme sunucusu |
| `@vitejs/plugin-react` | 6.3.0 | MIT | React dönüşümü |
| `vitest` | 5.1.2 | MIT | test çalıştırıcı |
| `react`, `react-dom` | 19.3.1 | MIT | **yalnızca** sınama uygulaması (`src/preview`) |
| `@types/node`, `@types/react`, `@types/react-dom` | 24.19.4 / 19.3.3 / 19.3.0 | MIT | tip bildirimleri |
| `ajv` | 8.20.0 | MIT | testlerde JSON şeması doğrulama |
| `eecircuit-engine` | 1.9.0 | MIT (© 2024 EElab.dev) | ngspice 45.2 WebAssembly derlemesi; **yalnızca** referans karşılaştırma testleri |

Kilit dosyasındaki 99 paketin (geçişli bağımlılıklar dahil) lisans dağılımı: MIT 61, Apache-2.0 23, MPL-2.0 12, BSD-3-Clause 2,
ISC 1. MPL-2.0 lisanslı paketler derleme araçlarının (CSS işleme) platform ikilileridir; yalnızca geliştirme sırasında kullanılır
ve dağıtıma girmez.

## 3. Dağıtımı etkileyebilecek noktalar

1. **Sınama uygulaması (`dist-preview/`) dağıtılırsa** paket içine `react` ve `react-dom` (MIT) ile `avr8js` (MIT) gömülür;
   bu paketlerin telif ve izin bildirimleri uygulamayla birlikte verilmelidir. Sınama uygulaması NOTREDA Labs ürününün parçası
   değildir; yalnızca geliştirme aracıdır.
2. **ngspice:** `eecircuit-engine`, ngspice'in WebAssembly derlemesini içerir. ngspice ağırlıklı olarak "Modified BSD" lisansıyla
   dağıtılır; kaynak ağacındaki bazı bileşenler farklı lisanslar taşır (ngspice `COPYING` dosyası). Bu modül ngspice'i **yalnızca
   geliştirme sırasında bağımsız referans olarak** kullanır; çalışma zamanında gerekmez ve teslimata (node_modules hariç) dahil
   değildir. ngspice ürünle birlikte dağıtılmak istenirse lisans yükümlülükleri ayrıca incelenmelidir — **bu inceleme yapılmamıştır.**
3. **Yerel (native) kod yoktur;** hiçbir GPL/LGPL/AGPL lisanslı bileşen çalışma zamanında kullanılmaz.
4. **Telemetri, ağ erişimi, API anahtarı veya kimlik bilgisi yoktur.** Paket çalışırken internet erişimi gerektirmez.

## 4. Yayımlanmış yöntemler ve atıflar (kod kopyalanmamıştır)

Aşağıdaki algoritmalar yayımlanmış kaynaklardan **özgün olarak** uygulanmıştır; herhangi bir benzeticinin kaynak kodu
kopyalanmamıştır.

- Değiştirilmiş Düğüm Analizi: C.-W. Ho, A. Ruehli, P. Brennan, "The modified nodal approach to network analysis", IEEE Trans.
  Circuits and Systems, 1975.
- Seyrek LU: J. R. Gilbert, T. Peierls, "Sparse partial pivoting in time proportional to arithmetic operations", SIAM J. Sci. Stat.
  Comput. 9 (1988).
- Newton sınırlama kuralları (`pnjlim`, `fetlim`, `limvds`) ve aygıt denklemleri (diyot, Gummel–Poon, Shichman–Hodges): L. W. Nagel,
  "SPICE2: A Computer Program to Simulate Semiconductor Circuits", UC Berkeley ERL-M520, 1975 ve SPICE3 belgelerinde tanımlanan
  denklemler.
- Tümleyenlik işlevi (CV/CC kaynak): A. Fischer, "A special Newton-type optimization method", Optimization 24 (1992).
- AVR komut kodlamaları (yerleşik çevirici): Microchip/Atmel "AVR Instruction Set Manual".
- Fiziksel sabitler: CODATA 2018 (Boltzmann sabiti, temel yük).

"SPICE" adı tarihsel yöntem ve netlist biçimini belirtmek için kullanılır; bu modül SPICE veya ngspice kaynak kodunu içermez.

## 5. Model verileri ve veri sayfaları

- Yarı iletken ön ayarları (1N4148, 1N400x, 1N581x, 2N2222, 2N3904, BC547, 2N7000 …) **tipik eğitim değerleridir**; üretici SPICE
  modelleri değildir ve üreticilerden kopyalanmamıştır. Üretici SPICE modelleri bu depoyla dağıtılmaz.
- Modellenen sınır değerleri (ör. LM358 için 32 V) kamuya açık veri sayfalarından alınmış sayısal olgulardır; kaynakları
  `COMPONENT_COMPATIBILITY.md` içinde belirtilmiştir. Veri sayfası metni veya şekli kopyalanmamıştır.
- Parça numaraları ve "Arduino", "Raspberry Pi", "ESP32", "STM32" gibi adlar ilgili sahiplerinin ticari markalarıdır; burada yalnızca
  uyumluluğu tanımlamak için kullanılır. Bu modül söz konusu şirketlerle bağlantılı veya onlar tarafından onaylı değildir.

## 6. Özgün içerik

`src/`, `tests/`, `examples/` (devreler ve AVR çevirici kaynakları dahil), `benchmarks/`, `scripts/`, `contracts/` ve belgeler bu
proje için yazılmıştır; üçüncü taraf aygıt yazılımı, netlist veya model dosyası içermez.
