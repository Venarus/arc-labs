import type { DiagnosticCode } from '../diagnostics/codes.ts';

export interface DiagnosticText {
  message: string;
  hint?: string;
}

/** Türkçe tanılama iletileri (varsayılan arayüz dili). `{ad}` yer tutucuları parametrelerle doldurulur. */
export const TR_DIAGNOSTICS: Record<DiagnosticCode, DiagnosticText> = {
  PROJECT_INVALID: {
    message: 'Proje verisi geçersiz: {detail}',
    hint: 'Proje anlık görüntüsünün paylaşılan şemaya (1.0.0) uyduğunu doğrulayın.',
  },
  PROJECT_SCHEMA_VERSION: {
    message: 'Desteklenmeyen şema sürümü: {version}. Beklenen sürüm: {expected}.',
  },
  REQUEST_INVALID: {
    message: 'Simülasyon isteği geçersiz: {detail}',
  },
  STALE_SNAPSHOT: {
    message: 'Sonuç eski bir proje sürümüne ait; güncel projeye uygulanamaz.',
    hint: 'Simülasyonu güncel proje anlık görüntüsüyle yeniden çalıştırın.',
  },
  PROBE_UNRESOLVED: {
    message: 'Sonda çözümlenemedi ve yok sayıldı: {detail}',
    hint: 'Sondanın gösterdiği düğüm, bileşen ve bacak kimliklerinin güncel projede bulunduğunu doğrulayın.',
  },
  PROBE_LIMIT_REACHED: {
    message: 'Sonda sayısı sınırı ({max}) aşıldı; {dropped} sonda kaydedilmedi.',
    hint: 'Daha az sonda isteyin veya maxWaveformSignals sınırını yükseltin.',
  },

  CONN_DUPLICATE_ID: {
    message: 'Yinelenen kimlik: {kind} "{id}" birden fazla kez tanımlanmış.',
    hint: 'Her bileşen, kablo, ağ ve bacak benzersiz ve kararlı bir kimliğe sahip olmalıdır.',
  },
  CONN_UNKNOWN_COMPONENT: {
    message: 'Bağlantı, projede bulunmayan bir bileşene işaret ediyor: "{componentId}" ({owner}).',
  },
  CONN_INVALID_PIN: {
    message: 'Geçersiz bağlantı noktası: "{componentId}" bileşeninde "{pinId}" adlı bir bacak yok.',
    hint: 'Geçerli bacaklar: {validPins}',
  },
  CONN_BROKEN_WIRE: {
    message: 'Kopuk bağlantı: "{wireId}" kablosunun {end} ucu geçerli bir bağlantı noktasına bağlı değil.',
  },
  CONN_NET_INCONSISTENT: {
    message: 'Tutarsız ağ tanımı: {detail}',
    hint: 'Motor, bildirilen tüm bağlantıları birleştirerek devam etti; ağ tanımlarını düzeltin.',
  },
  CONN_NO_GROUND: {
    message: 'Devrede toprak bağlantısı bulunamadı.',
    hint: 'Gerilimler "{node}" düğümüne göre hesaplandı. Kesin referans için devreye bir toprak ekleyin.',
  },
  CONN_NO_GROUND_REQUIRED: {
    message: 'Devrede toprak bağlantısı bulunamadı.',
    hint: 'Proje ayarı toprak referansını zorunlu kılıyor; devreye bir toprak bileşeni ekleyin.',
  },
  CONN_FLOATING_NODE: {
    message: 'Boşta (yüzen) düğüm: "{node}" düğümünün referansa doğru akım yolu yok.',
    hint: 'Bu düğümün DC gerilimi belirsizdir. Düğümü bir direnç veya kaynak üzerinden devreye bağlayın.',
  },
  CONN_UNCONNECTED_PIN: {
    message: 'Bağlanmamış bacak: "{componentId}" bileşeninin {count} bacağı hiçbir yere bağlı değil ({pinId}).',
  },
  CONN_DISCONNECTED_COMPONENT: {
    message: 'Bileşen devreye bağlı değil: "{componentId}".',
  },
  CONN_SELF_SHORTED: {
    message: 'Bileşenin uçları aynı düğüme bağlı: "{componentId}" kısa devre edilmiş, üzerinden akım akmaz.',
  },
  CONN_MULTIPLE_CIRCUITS: {
    message: 'Projede birbirinden bağımsız {count} devre var; her biri kendi referansına göre çözüldü.',
  },
  CONN_ISOLATED_CIRCUIT: {
    message: 'Yalıtılmış devre: "{componentId}" kaynağının beslediği bölümün toprakla iletken bağlantısı yok.',
    hint: 'Bu bölümün gerilimleri kendi referansına ("{node}" düğümü, 0 V) göre hesaplandı.',
  },
  CONN_LOOSE_NODE: {
    message: '"{node}" düğümünün gerilimini hiçbir bağlantı belirlemiyor; hesap sürsün diye düğümler toprağa 1 TΩ ile bağlandı.',
    hint: 'Çoğunlukla bağlanmamış bir besleme bacağındandır. Bu bağ devrenin geri kalanının sonucunu değiştirmez.',
  },

  MODEL_UNSUPPORTED: {
    message: 'Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" ({definitionId}).',
    hint: 'Bileşen açık devre sayıldı; sonuçlar bu bileşenin etkisini içermez.',
  },
  MODEL_UNSUPPORTED_ERROR: {
    message: 'Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" ({definitionId}).',
    hint: 'Proje ayarı desteklenmeyen bileşenlerde simülasyonu durduruyor.',
  },
  MODEL_NOT_IMPLEMENTED: {
    message: 'Bu bileşen henüz simülasyonu desteklemiyor: "{componentId}" için "{modelId}" modeli kayıtlı ama uygulanmadı.',
    hint: 'Bileşen açık devre sayıldı.',
  },
  MODEL_EXPERIMENTAL: {
    message: 'Deneysel model kullanılıyor: "{componentId}" ({modelId}). Sonuçlar doğrulanmamıştır.',
  },
  MODEL_ANALYSIS_UNSUPPORTED: {
    message: '"{componentId}" bileşeni ({modelId}) {analysis} analizinde desteklenmiyor.',
  },
  PARAM_INVALID: {
    message: 'Geçersiz elektriksel parametre: "{componentId}" bileşeninde {parameter} = {value}. {detail}',
  },
  PARAM_UNKNOWN: {
    message: 'Tanınmayan parametre yok sayıldı: "{componentId}" bileşeninde "{parameter}".',
  },
  ENV_INPUT_MISSING: {
    message: 'Çevresel giriş eksik: "{componentId}" için {input} değeri verilmedi.',
    hint: 'Sensör okumaları uydurulmaz; değeri simülasyon isteğinin "environment" alanında verin.',
  },

  SRC_VOLTAGE_CONFLICT: {
    message: 'Çakışan ideal gerilim kaynakları: {detail}',
    hint: 'Farklı gerilimli ideal kaynaklar paralel bağlanamaz; araya direnç ekleyin veya iç direnç tanımlayın.',
  },
  ELEC_SHORT_CIRCUIT: {
    message: 'Kısa devre algılandı: "{componentId}" kaynağının uçları doğrudan birbirine bağlı.',
    hint: 'Kaynağın uçları arasına bir yük yerleştirin.',
  },
  ELEC_OVERCURRENT: {
    message: 'Bileşenin modellenen akım sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}.',
  },
  ELEC_OVERVOLTAGE: {
    message: 'Bileşenin modellenen gerilim sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}.',
  },
  ELEC_OVERPOWER: {
    message: 'Bileşenin modellenen güç sınırı aşıldı: "{componentId}" üzerinde {value}, sınır {limit}.',
  },
  ELEC_REVERSE_POLARITY: {
    message: 'Ters kutuplama algılandı: "{componentId}" ({detail}).',
  },
  ELEC_SUPPLY_INVALID: {
    message: 'Geçersiz besleme bağlantısı: "{componentId}" ({detail}).',
  },
  ELEC_NO_STABLE_OPERATING_POINT: {
    message: 'Kararlı bir DC çalışma noktası yok: "{componentId}" ayrık durumu sürekli değişiyor (osilatör).',
    hint: 'Zaman davranışını görmek için geçici durum analizi kullanın.',
  },

  NUM_SINGULAR_MATRIX: {
    message: 'Devre denklemleri tekil: devre bu haliyle çözülemiyor ({detail}).',
    hint: 'Boşta düğümleri, ideal kaynak döngülerini ve kısa devre edilmiş kaynakları denetleyin.',
  },
  NUM_NO_CONVERGENCE: {
    message: 'Simülasyon yakınsamadı ({detail}).',
    hint: 'Bileşen parametrelerini denetleyin; gerekirse zaman adımını küçültün veya toleransları gevşetin.',
  },
  NUM_INSTABILITY: {
    message: 'Sayısal kararsızlık algılandı ({detail}).',
  },
  NUM_TIMESTEP_TOO_SMALL: {
    message: 'Simülasyon yakınsamadı: zaman adımı izin verilen en küçük değerin altına düştü (t = {time}).',
    hint: 'Ani değişen sinyallere yükselme süresi ekleyin veya en küçük adımı azaltın.',
  },
  NUM_CONVERGENCE_AID: {
    message: 'Çalışma noktası {method} yöntemiyle bulundu.',
  },

  LIMIT_EXCEEDED: {
    message: 'Simülasyon sınırı aşıldı: {limit} (değer {value}, sınır {max}).',
  },
  SIM_CANCELLED: {
    message: 'Simülasyon iptal edildi.',
  },
  WAVEFORM_DECIMATED: {
    message: 'Bellek sınırı nedeniyle dalga biçimleri seyreltildi (her {factor} adımdan biri saklandı).',
  },

  DIG_OUTPUT_CONFLICT: {
    message: 'Çakışan sayısal çıkışlar: "{net}" ağında birden fazla çıkış farklı seviyeler sürüyor.',
  },
  DIG_UNSTABLE_LOOP: {
    message: 'Kararsız geri besleme döngüsü: sıfır gecikmeli olaylar t = {time} anında sonlanmadı.',
    hint: 'Geri besleme yoluna yayılma gecikmesi ekleyin.',
  },
  DIG_EVENT_LIMIT: {
    message: 'Aşırı sayıda sayısal olay üretildi (sınır {max}).',
  },
  DIG_FLOATING_INPUT: {
    message: 'Sayısal giriş boşta: "{componentId}" bileşeninin "{pinId}" girişi sürülmüyor.',
  },
  DIG_TIMING_VIOLATION: {
    message: 'Zamanlama ihlali: "{componentId}" ({detail}).',
  },
  DIG_UNSUPPORTED_CONFIGURATION: {
    message: 'Desteklenmeyen mantık yapılandırması: {detail}',
  },
  DIG_COMPONENT_IGNORED: {
    message: '"{componentId}" bileşeni ({modelId}) saf sayısal analizde yok sayıldı.',
    hint: 'Analog bileşenlerle birlikte simülasyon için karma sinyal (geçici durum) analizini kullanın.',
  },
  DIG_TRACE_TRUNCATED: {
    message: 'Sayısal iz kayıt sınırına ulaştı ({max} olay); sonraki olaylar kaydedilmedi.',
  },

  INSTR_RESISTANCE_ENERGIZED: {
    message: 'Enerjili devrede direnç ölçümü güvenilir değildir.',
    hint: 'Kaynakları kapatın veya ölçülen parçayı devreden ayırın.',
  },
  INSTR_INVALID_CONFIGURATION: {
    message: 'Cihaz yapılandırması geçersiz: {detail}',
  },
  INSTR_OVERLOAD: {
    message: 'Ölçüm aralığı aşıldı: {detail}',
  },
  INSTR_NO_TRIGGER: {
    message: 'Tetikleme koşulu sağlanmadı; serbest çalışma görüntüsü gösteriliyor.',
  },

  SPICE_SYNTAX: {
    message: 'SPICE sözdizimi hatası (satır {line}): {detail}',
  },
  SPICE_UNSUPPORTED: {
    message: 'Desteklenmeyen SPICE öğesi yok sayıldı (satır {line}): {detail}',
  },
  SPICE_FORBIDDEN: {
    message: 'Güvenlik nedeniyle reddedilen SPICE yönergesi (satır {line}): {detail}',
    hint: 'İçe aktarılan netlistlerdeki komutlar çalıştırılmaz; dış dosyalar yalnızca izin verilen proje kaynaklarından okunur.',
  },
  SPICE_BACKEND_UNAVAILABLE: {
    message: 'SPICE arka ucu kullanılamıyor: {detail}',
  },

  MCU_FIRMWARE_INVALID: {
    message: 'Aygıt yazılımı geçersiz: {detail}',
  },
  MCU_FIRMWARE_MISSING: {
    message: '"{componentId}" kartında program yok; işlemci çalıştırılmadı.',
    hint: 'Kartı seçip "Kod" panelinden bir program yazın ya da hazır örneklerden birini yükleyin.',
  },
  MCU_UNSUPPORTED_BOARD: {
    message: 'Bu kart için emülasyon desteklenmiyor: {board}.',
  },
  MCU_CYCLE_LIMIT: {
    message: 'Mikrodenetleyici çevrim sınırına ulaşıldı ({max} çevrim); yürütme durduruldu.',
  },
  MCU_EXECUTION_FAULT: {
    message: 'Mikrodenetleyici yürütme hatası: {detail}',
  },
  MCU_SKETCH_INVALID: {
    message: '"{componentId}" programı derlenemedi: {detail}',
    hint: 'Hata satırı "Kod" panelinde işaretlidir. Kart, hata düzeltilene kadar çalışmaz.',
  },
  MCU_SKETCH_FAULT: {
    message: '"{componentId}" programı çalışırken durdu: {detail}',
  },
};
