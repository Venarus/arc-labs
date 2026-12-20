# Sanal Laboratuvar Cihazları (INSTRUMENT_GUIDE)

Bu paket cihazların **ölçüm ve hesap katmanını** sağlar; görsel paneller ana uygulamaya (PC 1) ve 3B motora (PC 2) aittir.
Tüm cihaz çıktıları simülasyon motorundan veya açıkça yapılandırılmış sinyal kaynaklarından gelir; değer uydurulmaz.
Doğrulama: `tests/instruments/instruments.test.ts` (ölçülen hatalar: ACCURACY_REPORT.md).

## 1. Sayısal multimetre — `measureWithMultimeter(project, config, options?)`

Ölçüm, cihazın eşdeğer devresi proje anlık görüntüsünün **bir kopyasına** eklenip motor gerçekten çalıştırılarak yapılır; bu
nedenle cihazın **yükleme etkisi** sonuçta yer alır. Yetkili proje durumuna dokunulmaz (eklenen bileşen kimlikleri `__dmm_` ile başlar).

| Kip (`mode`) | Bağlantı | Ölçüm modeli | Varsayılanlar |
|---|---|---|---|
| `dc-voltage` | `positive`, `negative` | Problar arasına giriş direnci; DC çalışma noktası | giriş direnci 10 MΩ |
| `ac-voltage` | `positive`, `negative` | Geçici durum penceresi üzerinde AC bileşenin gerçek RMS değeri (DC bileşen ayrıca raporlanır) | pencere `window` ile ayarlanır |
| `dc-current` | `seriesPin` | Seçilen bacağın bağlantısı açılır, araya şönt direnci girer | şönt 0,1 Ω |
| `ac-current` | `seriesPin` | Şönt akımının AC RMS değeri | |
| `resistance` | `positive`, `negative` | Açık devre gerilimi ve seri dirençli test kaynağı; `R = V/I` | 3 V, test akımı 0,1 mA |
| `continuity` | `positive`, `negative` | Direnç ölçümü + eşik | test akımı 1 mA, eşik 50 Ω |
| `diode` | `positive` (anot), `negative` | Test akımında ileri gerilim | test akımı 1 mA, açık devre 3 V |

Sonuç (`MultimeterReading`): `value`, `unit`, `display` (Türkçe biçimli metin, ör. `3,267 V`), `overload` (`range` aşıldı → "OL"),
`reliable`, `continuity?`, `dcComponent?`, `frequency?`, `diagnostics`, `simulation` (kullanılan motor sonucu).

- **Enerjili devrede direnç ölçümü:** direnç/süreklilik/diyot kiplerinde devre önce cihaz bağlı DEĞİLKEN çözülür. Problar arasında
  gerilim veya akım veren bir kaynak varsa okuma `reliable: false` olarak işaretlenir ve `INSTR_RESISTANCE_ENERGIZED` uyarısı
  verilir; güvenilir bir direnç değeri olarak sunulmaz.
- Ampermetre devreye **seri** girer: `seriesPin` olarak verilen bacağın tüm bağlantıları şöntün öbür ucuna taşınır.
- Geçersiz yapılandırma (eksik prob, bilinmeyen bacak) `INSTR_INVALID_CONFIGURATION` hatasıdır.

```ts
const reading = await measureWithMultimeter(project, {
  mode: 'dc-voltage',
  positive: { componentId: 'R2', pinId: 'a' },
  negative: { componentId: 'R2', pinId: 'b' },
  inputResistance: 10e6,
});
```

## 2. Osiloskop — `captureOscilloscope(result, config)`

Geçici durum (veya karma sinyal) sonucundaki dalga biçimleri üzerinde çalışır; devreyi yüklemez (ideal prob).

| Ayar | Açıklama |
|---|---|
| `channels[]` | `{ signalId, label?, voltsPerDivision?, offset?, coupling?: 'dc' \| 'ac', enabled? }` — `signalId` sonda kimliğidir (ör. `v(out)`) |
| `timePerDivision`, `horizontalDivisions` (10), `verticalDivisions` (8) | Zaman tabanı ve ızgara |
| `trigger` | `{ source, level, edge: 'rising' \| 'falling', mode?: 'auto' \| 'normal', hysteresis?, holdoff? }` |
| `triggerPosition` | Tetikleme anının pencere içindeki konumu (0..1) |
| `samples` | Pencere başına örnek sayısı (yeniden örnekleme, doğrusal ara değerleme) |
| `cursors` | `{ t1, t2 }` → kanal başına `v1, v2, deltaV`; `deltaT`, `1/deltaT` |

Çıktı (`OscilloscopeCapture`): `triggered`, `triggerTime`, pencere sınırları, `sampleInterval`, kanal başına örnekler, `clipped`
(dikey aralık taşması) ve **otomatik ölçümler** (`WaveformMeasurements`): en küçük, en büyük (tepe), tepeden tepeye, ortalama, RMS,
AC RMS, frekans, periyot, görev oranı, tam çevrim sayısı. `voltsPerDivision` verilmezse 1-2-5 dizisinden otomatik seçilir.

- Tetikleme koşulu bulunamazsa `INSTR_NO_TRIGGER` tanılaması verilir ve `triggered: false` döner: `mode: 'normal'` iken
  yakalama boş kalır; `auto` (varsayılan) kipinde pencere kaydın sonuna hizalanır (serbest çalışma).
- Frekans ve görev oranı, sinyalin orta seviyesinden geçişlere göre hesaplanır; tam çevrim yoksa `null` döner (değer uydurulmaz).
- Ölçüm doğruluğu simülasyonun örnekleme çözünürlüğüne bağlıdır (`maxStep`, `maxPoints`).

## 3. Fonksiyon üreteci — `createFunctionGenerator(id, settings)`

Devrenin parçasıdır: `function-generator` model kimliğiyle bir bileşen örneği üretir (`pos`, `neg` bacakları).

| Ayar | Açıklama |
|---|---|
| `waveform` | `sine`, `square`, `triangle`, `pulse` (ve `dc`) |
| `frequency` (Hz), `amplitude` (V, tepe), `offset` (V) | |
| `dutyCycle` | kare/darbe için 0–1 (hariç) |
| `phase` (derece) | |
| `outputImpedance` | varsayılan 50 Ω; yük altında çıkış gerilimi buna göre düşer |
| `edgeTime` | kare/darbe yükselme-düşme süresi |
| `enabled` | kapalıyken çıkış 0 V (çıkış empedansı devrede kalır) |

`functionGeneratorOutput(settings, t)` yüksüz çıkışın analitik değerini verir (panel önizlemesi için). Geçersiz ayarlar
(`frekans ≤ 0`, görev oranı aralık dışı) `InstrumentSettingsError` fırlatır.

## 4. Laboratuvar güç kaynağı — `createPowerSupply(id, settings)` / `readPowerSupply(result, id)`

`lab-power-supply` modeli: ayarlanabilir gerilim, akım sınırı, çıkış aç/kapat. **Sabit gerilim / sabit akım (CV/CC)** geçişi
tümleyenlik koşuluyla çözülür: yük akımı sınırın altındaysa çıkış ayarlanan gerilimdedir (CV); aksi halde akım sınırda tutulur ve
gerilim düşer (CC).

`readPowerSupply` → `{ voltage, current, power, mode: 'CV' | 'CC' | 'OFF', setVoltage, currentLimit }` (gösterge değerleri
simülasyon sonucundan okunur).

Sınırlamalar: ideal düzenleme (çıkış kapasitesi, geçiş yanıtı, regülasyon hatası ve dalgalanma modellenmez). Sabit gerilim
kipinde ideal kaynak gibi akım da YUTABİLİR; gerçek tek çeyrekli kaynaklar akım yutmaz.

## 5. Mantık analizörü — `captureLogicAnalyzer(result, config)`

Sayısal veya karma sinyal sonucundaki sayısal izler (olay listeleri) üzerinde çalışır.

| Ayar | Açıklama |
|---|---|
| `channels[]` | Sayısal iz kimlikleri (ör. `d(clk)`, karma analizde `d(U1.D13)`) |
| `trigger` | `{ channel, type: 'rising' \| 'falling' \| 'change' }` veya `{ type: 'pattern', levels: { [kanal]: 'L' \| 'H' \| 'X' \| 'Z' } }` |
| `preTrigger`, `postTrigger` | Tetikleme öncesi/sonrası pencere (s) |
| `maxEvents` | Kanal başına olay sınırı (aşılırsa `truncated`) |

Kanal çıktısı: başlangıç seviyesi, olay zamanları ve durumları (L / H / **X / Z korunur**), yükselen/düşen kenar sayıları, periyot,
frekans, yüksek kalma oranı, en kısa yüksek/alçak darbe. İzler olay tabanlıdır; örnekler arasında değer uydurulmaz.

## 6. Dalga biçimi ölçüm yardımcıları

`measureWaveform(time, values, from?, to?)`, `levelCrossings(time, values, level, rising, hysteresis?, from?, to?)`,
`resample(time, values, start, end, samples)`, `valueAt(time, values, t)`, `autoScale(span, divisions)`.

## 7. Sınama uygulamasındaki paneller

`npm run dev` ile açılan sınama uygulamasında multimetre (kip ve prob seçimi, gerçek ölçüm) ve osiloskop (iki kanal, zaman/bölme,
tetikleme kenarı ve seviyesi, otomatik ölçümler) panelleri bu işlevleri kullanır. Gerçek ekran görüntüleri: `docs/screenshots/`.
