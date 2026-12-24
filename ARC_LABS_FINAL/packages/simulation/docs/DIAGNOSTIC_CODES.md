# Tanılama Kodları

Bu dosya `npm run reports` tarafından `src/diagnostics/codes.ts` ve `src/locales` içeriğinden üretilir.
Kodlar kararlıdır: sürümler arasında yeniden adlandırılmaz, yalnızca yenileri eklenir. Biçim: `contracts/diagnostic.schema.json`.

- **error / simulation-error**: simülasyon yapılamadı veya sonuç güvenilir değil.
- **warning / electrical-warning**: devre çözüldü, ancak elektriksel veya yapısal bir sorun var.
- **info / information**: bilgilendirme.

| Kod | Önem | Kategori | Türkçe ileti | Öneri | English |
|---|---|---|---|---|---|
| `PROJECT_INVALID` | error | validation | Proje verisi geçersiz: {detail} | Proje anlık görüntüsünün paylaşılan şemaya (1.0.0) uyduğunu doğrulayın. | Invalid project data: {detail} |
| `PROJECT_SCHEMA_VERSION` | error | validation | Desteklenmeyen şema sürümü: {version}. Beklenen sürüm: {expected}. |  | Unsupported schema version: {version}. Expected: {expected}. |
| `REQUEST_INVALID` | error | validation | Simülasyon isteği geçersiz: {detail} |  | Invalid simulation request: {detail} |
| `STALE_SNAPSHOT` | error | validation | Sonuç eski bir proje sürümüne ait; güncel projeye uygulanamaz. | Simülasyonu güncel proje anlık görüntüsüyle yeniden çalıştırın. | The result belongs to an older project revision and cannot be applied. |
| `PROBE_UNRESOLVED` | warning | validation | Sonda çözümlenemedi ve yok sayıldı: {detail} | Sondanın gösterdiği düğüm, bileşen ve bacak kimliklerinin güncel projede bulunduğunu doğrulayın. | Probe could not be resolved and was ignored: {detail} |
| `PROBE_LIMIT_REACHED` | warning | limit | Sonda sayısı sınırı ({max}) aşıldı; {dropped} sonda kaydedilmedi. | Daha az sonda isteyin veya maxWaveformSignals sınırını yükseltin. | Probe limit ({max}) reached; {dropped} probe(s) were not recorded. |
| `CONN_DUPLICATE_ID` | error | connectivity | Yinelenen kimlik: {kind} "{id}" birden fazla kez tanımlanmış. | Her bileşen, kablo, ağ ve bacak benzersiz ve kararlı bir kimliğe sahip olmalıdır. | Duplicate identifier: {kind} "{id}" is defined more than once. |
| `CONN_UNKNOWN_COMPONENT` | error | connectivity | Bağlantı, projede bulunmayan bir bileşene işaret ediyor: "{componentId}" ({owner}). |  | A connection references a component that does not exist: "{componentId}" ({owner}). |
| `CONN_INVALID_PIN` | error | connectivity | Geçersiz bağlantı noktası: "{componentId}" bileşeninde "{pinId}" adlı bir bacak yok. | Geçerli bacaklar: {validPins} | Invalid pin: component "{componentId}" has no pin named "{pinId}". |
| `CONN_BROKEN_WIRE` | error | connectivity | Kopuk bağlantı: "{wireId}" kablosunun {end} ucu geçerli bir bağlantı noktasına bağlı değil. |  | Broken connection: the {end} end of wire "{wireId}" is not attached to a valid pin. |
| `CONN_NET_INCONSISTENT` | warning | connectivity | Tutarsız ağ tanımı: {detail} | Motor, bildirilen tüm bağlantıları birleştirerek devam etti; ağ tanımlarını düzeltin. | Inconsistent net definition: {detail} |
| `CONN_NO_GROUND` | warning | connectivity | Devrede toprak bağlantısı bulunamadı. | Gerilimler "{node}" düğümüne göre hesaplandı. Kesin referans için devreye bir toprak ekleyin. | No ground connection was found in the circuit. |
| `CONN_NO_GROUND_REQUIRED` | error | connectivity | Devrede toprak bağlantısı bulunamadı. | Proje ayarı toprak referansını zorunlu kılıyor; devreye bir toprak bileşeni ekleyin. | No ground connection was found in the circuit. |
| `CONN_FLOATING_NODE` | warning | connectivity | Boşta (yüzen) düğüm: "{node}" düğümünün referansa doğru akım yolu yok. | Bu düğümün DC gerilimi belirsizdir. Düğümü bir direnç veya kaynak üzerinden devreye bağlayın. | Floating node: node "{node}" has no current path to the reference. |
| `CONN_UNCONNECTED_PIN` | info | connectivity | Bağlanmamış bacak: "{componentId}" bileşeninin {count} bacağı hiçbir yere bağlı değil ({pinId}). |  | Unconnected pin: {count} pin(s) of component "{componentId}" are not connected ({pinId}). |
| `CONN_DISCONNECTED_COMPONENT` | warning | connectivity | Bileşen devreye bağlı değil: "{componentId}". |  | Component is not connected to the circuit: "{componentId}". |
| `CONN_SELF_SHORTED` | info | connectivity | Bileşenin uçları aynı düğüme bağlı: "{componentId}" kısa devre edilmiş, üzerinden akım akmaz. |  | All terminals of "{componentId}" are on the same node; it is shorted and carries no current. |
| `CONN_MULTIPLE_CIRCUITS` | info | connectivity | Projede birbirinden bağımsız {count} devre var; her biri kendi referansına göre çözüldü. |  | The project contains {count} independent circuits; each was solved against its own reference. |
| `CONN_ISOLATED_CIRCUIT` | info | connectivity | Yalıtılmış devre: "{componentId}" kaynağının beslediği bölümün toprakla iletken bağlantısı yok. | Bu bölümün gerilimleri kendi referansına ("{node}" düğümü, 0 V) göre hesaplandı. | Isolated circuit: the section fed by source "{componentId}" has no conductive connection to ground. |
| `CONN_LOOSE_NODE` | info | connectivity | "{node}" düğümünün gerilimini hiçbir bağlantı belirlemiyor; hesap sürsün diye düğümler toprağa 1 TΩ ile bağlandı. | Çoğunlukla bağlanmamış bir besleme bacağındandır. Bu bağ devrenin geri kalanının sonucunu değiştirmez. | Nothing sets the voltage of node "{node}"; nodes were tied to ground through 1 TΩ so that the calculation could go on. |
| `MODEL_UNSUPPORTED` | warning | model | Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" ({definitionId}). | Bileşen açık devre sayıldı; sonuçlar bu bileşenin etkisini içermez. | This component does not support simulation yet: "{componentId}" ({definitionId}). |
| `MODEL_UNSUPPORTED_ERROR` | error | model | Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" ({definitionId}). | Proje ayarı desteklenmeyen bileşenlerde simülasyonu durduruyor. | This component does not support simulation yet: "{componentId}" ({definitionId}). |
| `MODEL_NOT_IMPLEMENTED` | warning | model | Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" için "{modelId}" modeli kayıtlı ama uygulanmadı. | Bileşen açık devre sayıldı. | This component does not support simulation yet: model "{modelId}" for "{componentId}" is registered but not implemented. |
| `MODEL_EXPERIMENTAL` | info | model | Deneysel model kullanılıyor: "{componentId}" ({modelId}). Sonuçlar doğrulanmamıştır. |  | Experimental model in use: "{componentId}" ({modelId}). Results are not validated. |
| `MODEL_ANALYSIS_UNSUPPORTED` | error | model | "{componentId}" bileşeni ({modelId}) {analysis} analizinde desteklenmiyor. |  | Component "{componentId}" ({modelId}) is not supported in {analysis} analysis. |
| `PARAM_INVALID` | error | model | Geçersiz elektriksel parametre: "{componentId}" bileşeninde {parameter} = {value}. {detail} |  | Invalid electrical parameter: {parameter} = {value} on "{componentId}". {detail} |
| `PARAM_UNKNOWN` | info | model | Tanınmayan parametre yok sayıldı: "{componentId}" bileşeninde "{parameter}". |  | Unknown parameter ignored: "{parameter}" on "{componentId}". |
| `ENV_INPUT_MISSING` | error | model | Çevresel giriş eksik: "{componentId}" için {input} değeri verilmedi. | Sensör okumaları uydurulmaz; değeri simülasyon isteğinin "environment" alanında verin. | Missing environmental input: no {input} value was provided for "{componentId}". |
| `SRC_VOLTAGE_CONFLICT` | error | electrical | Çakışan ideal gerilim kaynakları: {detail} | Farklı gerilimli ideal kaynaklar paralel bağlanamaz; araya direnç ekleyin veya iç direnç tanımlayın. | Conflicting ideal voltage sources: {detail} |
| `ELEC_SHORT_CIRCUIT` | error | electrical | Kısa devre algılandı: "{componentId}" kaynağının uçları doğrudan birbirine bağlı. | Kaynağın uçları arasına bir yük yerleştirin. | Short circuit detected: the terminals of source "{componentId}" are tied together. |
| `ELEC_OVERCURRENT` | warning | electrical | Bileşenin modellenen akım sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}. |  | Modeled current limit exceeded: {value} through "{componentId}", limit {limit}. |
| `ELEC_OVERVOLTAGE` | warning | electrical | Bileşenin modellenen gerilim sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}. |  | Modeled voltage limit exceeded: {value} across "{componentId}", limit {limit}. |
| `ELEC_OVERPOWER` | warning | electrical | Bileşenin modellenen güç sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}. |  | Modeled power limit exceeded: {value} in "{componentId}", limit {limit}. |
| `ELEC_REVERSE_POLARITY` | warning | electrical | Ters kutuplama algılandı: "{componentId}" ({detail}). |  | Reverse polarity detected: "{componentId}" ({detail}). |
| `ELEC_SUPPLY_INVALID` | warning | electrical | Geçersiz besleme bağlantısı: "{componentId}" ({detail}). |  | Invalid supply connection: "{componentId}" ({detail}). |
| `ELEC_NO_STABLE_OPERATING_POINT` | warning | electrical | Kararlı bir DC çalışma noktası yok: "{componentId}" ayrık durumu sürekli değişiyor (osilatör). | Zaman davranışını görmek için geçici durum analizi kullanın. | No stable DC operating point: the discrete state of "{componentId}" keeps changing (oscillator). |
| `NUM_SINGULAR_MATRIX` | error | numerical | Devre denklemleri tekil: devre bu haliyle çözülemiyor ({detail}). | Boşta düğümleri, ideal kaynak döngülerini ve kısa devre edilmiş kaynakları denetleyin. | The circuit equations are singular and cannot be solved ({detail}). |
| `NUM_NO_CONVERGENCE` | error | numerical | Simülasyon yakınsamadı ({detail}). | Bileşen parametrelerini denetleyin; gerekirse zaman adımını küçültün veya toleransları gevşetin. | The simulation did not converge ({detail}). |
| `NUM_INSTABILITY` | error | numerical | Sayısal kararsızlık algılandı ({detail}). |  | Numerical instability detected ({detail}). |
| `NUM_TIMESTEP_TOO_SMALL` | error | numerical | Simülasyon yakınsamadı: zaman adımı izin verilen en küçük değerin altına düştü (t = {time}). | Ani değişen sinyallere yükselme süresi ekleyin veya en küçük adımı azaltın. | The simulation did not converge: the time step fell below the minimum (t = {time}). |
| `NUM_CONVERGENCE_AID` | info | numerical | Çalışma noktası {method} yöntemiyle bulundu. |  | The operating point was found using {method}. |
| `LIMIT_EXCEEDED` | error | limit | Simülasyon sınırı aşıldı: {limit} (değer {value}, sınır {max}). |  | Simulation limit exceeded: {limit} (value {value}, limit {max}). |
| `SIM_CANCELLED` | info | limit | Simülasyon iptal edildi. |  | The simulation was cancelled. |
| `WAVEFORM_DECIMATED` | info | limit | Bellek sınırı nedeniyle dalga biçimleri seyreltildi (her {factor} adımdan biri saklandı). |  | Waveforms were decimated because of the memory limit (one of every {factor} steps was stored). |
| `DIG_OUTPUT_CONFLICT` | warning | digital | Çakışan sayısal çıkışlar: "{net}" ağında birden fazla çıkış farklı seviyeler sürüyor. |  | Conflicting digital outputs: multiple outputs drive different levels on net "{net}". |
| `DIG_UNSTABLE_LOOP` | error | digital | Kararsız geri besleme döngüsü: sıfır gecikmeli olaylar t = {time} anında sonlanmadı. | Geri besleme yoluna yayılma gecikmesi ekleyin. | Unstable feedback loop: zero-delay events did not settle at t = {time}. |
| `DIG_EVENT_LIMIT` | error | digital | Aşırı sayıda sayısal olay üretildi (sınır {max}). |  | Excessive digital event generation (limit {max}). |
| `DIG_FLOATING_INPUT` | warning | digital | Sayısal giriş boşta: "{componentId}" bileşeninin "{pinId}" girişi sürülmüyor. |  | Floating digital input: input "{pinId}" of "{componentId}" is not driven. |
| `DIG_TIMING_VIOLATION` | warning | digital | Zamanlama ihlali: "{componentId}" ({detail}). |  | Timing violation: "{componentId}" ({detail}). |
| `DIG_UNSUPPORTED_CONFIGURATION` | error | digital | Desteklenmeyen mantık yapılandırması: {detail} |  | Unsupported logic configuration: {detail} |
| `DIG_COMPONENT_IGNORED` | info | digital | "{componentId}" bileşeni ({modelId}) saf sayısal analizde yok sayıldı. | Analog bileşenlerle birlikte simülasyon için karma sinyal (geçici durum) analizini kullanın. | Component "{componentId}" ({modelId}) was ignored in pure digital analysis. |
| `DIG_TRACE_TRUNCATED` | info | limit | Sayısal iz kayıt sınırına ulaştı ({max} olay); sonraki olaylar kaydedilmedi. |  | Digital trace reached the recording limit ({max} events); later events were not recorded. |
| `INSTR_RESISTANCE_ENERGIZED` | warning | instrument | Enerjili devrede direnç ölçümü güvenilir değildir. | Kaynakları kapatın veya ölçülen parçayı devreden ayırın. | Resistance measurement on an energized circuit is not reliable. |
| `INSTR_INVALID_CONFIGURATION` | error | instrument | Cihaz yapılandırması geçersiz: {detail} |  | Invalid instrument configuration: {detail} |
| `INSTR_OVERLOAD` | warning | instrument | Ölçüm aralığı aşıldı: {detail} |  | Measurement range exceeded: {detail} |
| `INSTR_NO_TRIGGER` | info | instrument | Tetikleme koşulu sağlanmadı; serbest çalışma görüntüsü gösteriliyor. |  | Trigger condition not met; showing a free-running capture. |
| `SPICE_SYNTAX` | error | spice | SPICE sözdizimi hatası (satır {line}): {detail} |  | SPICE syntax error (line {line}): {detail} |
| `SPICE_UNSUPPORTED` | warning | spice | Desteklenmeyen SPICE öğesi yok sayıldı (satır {line}): {detail} |  | Unsupported SPICE item ignored (line {line}): {detail} |
| `SPICE_FORBIDDEN` | error | security | Güvenlik nedeniyle reddedilen SPICE yönergesi (satır {line}): {detail} | İçe aktarılan netlistlerdeki komutlar çalıştırılmaz; dış dosyalar yalnızca izin verilen proje kaynaklarından okunur. | SPICE directive rejected for security reasons (line {line}): {detail} |
| `SPICE_BACKEND_UNAVAILABLE` | warning | spice | SPICE arka ucu kullanılamıyor: {detail} |  | SPICE backend unavailable: {detail} |
| `MCU_FIRMWARE_INVALID` | error | microcontroller | Aygıt yazılımı geçersiz: {detail} |  | Invalid firmware: {detail} |
| `MCU_FIRMWARE_MISSING` | warning | microcontroller | "{componentId}" kartında program yok; işlemci çalıştırılmadı. | Kartı seçip "Kod" panelinden bir program yazın ya da hazır örneklerden birini yükleyin. | Board "{componentId}" has no program; the CPU was not run. |
| `MCU_UNSUPPORTED_BOARD` | error | microcontroller | Bu kart için emülasyon desteklenmiyor: {board}. |  | Emulation is not supported for this board: {board}. |
| `MCU_CYCLE_LIMIT` | warning | microcontroller | Mikrodenetleyici çevrim sınırına ulaşıldı ({max} çevrim); yürütme durduruldu. |  | Microcontroller cycle limit reached ({max} cycles); execution stopped. |
| `MCU_EXECUTION_FAULT` | error | microcontroller | Mikrodenetleyici yürütme hatası: {detail} |  | Microcontroller execution fault: {detail} |
| `MCU_SKETCH_INVALID` | error | microcontroller | "{componentId}" programı derlenemedi: {detail} | Hata satırı "Kod" panelinde işaretlidir. Kart, hata düzeltilene kadar çalışmaz. | The program of "{componentId}" does not compile: {detail} |
| `MCU_SKETCH_FAULT` | error | microcontroller | "{componentId}" programı çalışırken durdu: {detail} |  | The program of "{componentId}" stopped while running: {detail} |
