import type { CommandAction } from '../integration/commands';
import type { EngineErrorCode } from '../shared/errors';

/**
 * Turkish - the default interface language of NOTREDA Labs and the reference catalogue.
 * Every other language must provide the same keys (see `LocaleMessages`).
 * Placeholders are written as {name}.
 */

type RequiredKeys = `error.${EngineErrorCode}` | `action.${CommandAction}`;

export const tr = {
  // Tools ---------------------------------------------------------------------------------
  'tool.select': 'Seç',
  'tool.select.tip': 'Seç: bileşen veya kabloya tıklayın, boş alanda sürükleyerek alan seçin (S)',
  'tool.move': 'Taşı',
  'tool.move.tip': 'Taşı: bileşeni sürükleyin; Shift ile dikey, Alt ile yakalama kapalı (T)',
  'tool.rotate': 'Döndür',
  'tool.rotate.tip': 'Döndür: bileşeni sürükleyerek dikey eksende çevirin (D); R tuşu 90° döndürür',
  'tool.wire': 'Kablo Bağla',
  'tool.wire.tip': 'Kablo Bağla: bir bağlantı noktasına, ardından ikinci bağlantı noktasına tıklayın (K)',
  'tool.pan': 'Kaydır',
  'tool.pan.tip': 'Kaydır: görünümü sol tuşla sürükleyerek kaydırın',
  'tool.orbit': 'Yörünge',
  'tool.orbit.tip': 'Yörünge: görünümü sol tuşla sürükleyerek döndürün',

  // Commands ------------------------------------------------------------------------------
  'command.addComponent': 'Bileşen Ekle',
  'command.addComponent.tip': 'Bileşen Ekle: listeden seçip çalışma alanına tıklayın veya sürükleyip bırakın',
  'command.delete': 'Sil',
  'command.delete.tip': 'Seçili bileşenleri ve kabloları sil (Delete)',
  'command.duplicate': 'Çoğalt',
  'command.duplicate.tip': 'Seçili bileşenleri çoğalt (Ctrl+D)',
  'command.rotateLeft': 'Sola Döndür',
  'command.rotateLeft.tip': 'Seçimi saat yönünün tersine döndür (Shift+R)',
  'command.rotateRight': 'Sağa Döndür',
  'command.rotateRight.tip': 'Seçimi saat yönünde döndür (R)',
  'command.undo': 'Geri Al',
  'command.undo.tip': 'Son işlemi geri al (Ctrl+Z)',
  'command.redo': 'Yinele',
  'command.redo.tip': 'Geri alınan işlemi yinele (Ctrl+Y)',
  'command.cancelConnection': 'Bağlantıyı İptal Et',
  'command.cancelConnection.tip': 'Tamamlanmamış kabloyu iptal et (Esc)',
  'command.cancel': 'İptal',
  'command.selectAll': 'Tümünü Seç',

  // Camera and views ----------------------------------------------------------------------
  'view.top': 'Üst Görünüm',
  'view.top.short': 'Üst',
  'view.front': 'Ön Görünüm',
  'view.front.short': 'Ön',
  'view.side': 'Yan Görünüm',
  'view.side.short': 'Yan',
  'view.isometric': 'İzometrik',
  'view.isometric.short': 'İzo',
  'view.perspective': 'Perspektif',
  'view.perspective.short': 'Persp',
  'view.orthographic': 'Ortografik',
  'view.orthographic.short': 'Orto',
  'view.top.tip': 'Üst Görünüm: çalışma alanına yukarıdan bak (7)',
  'view.front.tip': 'Ön Görünüm: çalışma alanına önden bak (1)',
  'view.side.tip': 'Yan Görünüm: çalışma alanına yandan bak (3)',
  'view.isometric.tip': 'İzometrik: eş ölçekli ortografik görünüm (9)',
  'view.perspective.tip': 'Perspektif: derinlik algılı görünüm (5)',
  'view.orthographic.tip': 'Ortografik: paralel izdüşüm, ölçüler bozulmaz (5)',
  'camera.reset': 'Kamerayı Sıfırla',
  'camera.reset.tip': 'Kamerayı başlangıç konumuna döndür (0)',
  'camera.focusSelection': 'Seçilene Odaklan',
  'camera.focusSelection.tip': 'Seçili bileşenleri görünüme sığdır (F)',
  'camera.fitAll': 'Tümünü Sığdır',
  'camera.fitAll.tip': 'Bütün bileşenleri görünüme sığdır (H)',
  'camera.zoomIn': 'Yakınlaştır',
  'camera.zoomOut': 'Uzaklaştır',
  'camera.sensitivity': 'Hareket Hassasiyeti',
  'camera.sensitivity.tip': 'Döndürme, kaydırma ve yakınlaştırma hızını ayarla',
  'camera.navigationHelp':
    'Sağ tuşla sürükle: döndür · Orta tuşla sürükle: kaydır · Tekerlek: yakınlaştır',
  'toolbar.navigation': 'Görünüm araç çubuğu',
  'toolbar.edit': 'Düzenleme araç çubuğu',

  // Graphics quality ----------------------------------------------------------------------
  'quality.label': 'Grafik Kalitesi',
  'quality.low': 'Düşük',
  'quality.medium': 'Orta',
  'quality.high': 'Yüksek',
  'quality.tip': 'Grafik kalitesi yalnızca görüntüyü etkiler; devre bağlantıları değişmez',

  // Wires and connection points -----------------------------------------------------------
  'pin.connectionPoint': 'Bağlantı Noktası',
  'pin.free': 'Boş',
  'pin.occupied': 'Dolu',
  'hover.pin': '{component} · {pin}',
  'wire.label': 'Kablo',
  'wire.color': 'Kablo Rengi',
  'wire.curvature': 'Kablo Eğriliği',
  'wire.routePoints': 'Yönlendirme Noktaları',
  'wire.addRoutePoint.tip': 'Yönlendirme noktası eklemek için kabloya çift tıklayın',
  'wire.disconnectStart': 'Başlangıç Ucunu Ayır',
  'wire.disconnectEnd': 'Bitiş Ucunu Ayır',
  'wire.looseEnd': 'Bağlı değil',
  'wireColor.red': 'Kırmızı',
  'wireColor.black': 'Siyah',
  'wireColor.yellow': 'Sarı',
  'wireColor.green': 'Yeşil',
  'wireColor.blue': 'Mavi',
  'wireColor.orange': 'Turuncu',
  'wireColor.white': 'Beyaz',
  'wireColor.purple': 'Mor',
  'wireColor.brown': 'Kahverengi',
  'wireColor.gray': 'Gri',

  // Readouts ------------------------------------------------------------------------------
  'readout.position': 'X {x}  Y {y}  Z {z} mm',
  'readout.angle': 'Açı {angle}°',

  // Status messages -----------------------------------------------------------------------
  'message.routePointLimit': 'Bir kabloda en fazla {limit} yönlendirme noktası olabilir.',
  'message.noFreeSpace': 'Kopyalar için yeterli boş alan bulunamadı.',
  'message.contextLost': 'Grafik bağlamı kaybedildi. Görüntü geri gelene kadar bekleyin.',
  'message.contextRestored': 'Grafik bağlamı geri yüklendi.',
  'message.unexpectedError': 'Beklenmeyen bir hata oluştu: {detail}',
  'message.simulationUnavailable': 'Simülasyon kullanılamıyor: simülasyon modülü bağlı değil.',
  'message.simulationActive': 'Simülasyon verisi gösteriliyor ({source}).',
  'message.commandRejected': 'Değişiklik uygulanamadı: {reason}',
  'message.noProject': 'Açık bir proje yok.',
  'message.viewUnavailable': 'Alttan görünüm yok: kamera çalışma yüzeyinin altına inmez.',

  // Undo / redo descriptions --------------------------------------------------------------
  'action.addComponent': 'Bileşen ekle',
  'action.removeSelection': 'Seçimi sil',
  'action.moveComponents': 'Bileşenleri taşı',
  'action.rotateComponents': 'Bileşenleri döndür',
  'action.duplicateSelection': 'Seçimi çoğalt',
  'action.transformComponent': 'Bileşen konumunu ayarla',
  'action.updateComponent': 'Bileşeni güncelle',
  'action.addWire': 'Kablo bağla',
  'action.removeWire': 'Kabloyu sil',
  'action.editWireRoute': 'Kablo yolunu düzenle',
  'action.recolorWire': 'Kablo rengini değiştir',
  'action.reconnectWire': 'Kablo ucunu yeniden bağla',
  'action.disconnectWire': 'Kablo ucunu ayır',
  'action.renameNet': 'Bağlantı ağını yeniden adlandır',
  'action.updateSettings': 'Görünüm ayarlarını kaydet',

  // Errors --------------------------------------------------------------------------------
  'error.PROJECT_INVALID': 'Proje dosyası geçersiz ({reason}).',
  'error.SCHEMA_VERSION_UNSUPPORTED':
    'Proje biçimi sürümü desteklenmiyor: {version}. Desteklenen sürüm: {supported}.',
  'error.ID_INVALID': 'Geçersiz kimlik ({kind}): {id}.',
  'error.ID_DUPLICATE': 'Bu kimlik zaten kullanılıyor ({kind}): {id}.',
  'error.COMPONENT_NOT_FOUND': 'Bileşen bulunamadı: {componentId}.',
  'error.DEFINITION_NOT_FOUND': 'Bileşen tanımı bulunamadı: {definitionId}.',
  'error.DEFINITION_INVALID': 'Bileşen tanımı geçersiz: {definitionId} ({reason}).',
  'error.PIN_NOT_FOUND': 'Bağlantı noktası bulunamadı: {componentId} · {pinId}.',
  'error.WIRE_NOT_FOUND': 'Kablo bulunamadı: {wireId}.',
  'error.NET_NOT_FOUND': 'Bağlantı ağı bulunamadı: {netId}.',
  'error.CONTACT_NOT_FOUND': 'Bu bacak belirtilen yuvaya takılı değil: {componentId} · {pinId}.',
  'error.CONNECTION_SAME_PIN': 'Bir kablonun iki ucu aynı bağlantı noktasına bağlanamaz.',
  'error.CONNECTION_SAME_COMPONENT': 'Bir bileşenin bacağı kendi yuvasına takılamaz.',
  'error.CONNECTION_INCOMPATIBLE': 'Bu bağlantı noktaları birbirine uymuyor ({from} → {to}).',
  'error.CONNECTION_OCCUPIED': 'Bu bağlantı noktası dolu: {componentId} · {pinId}.',
  'error.CONNECTION_DUPLICATE': 'Bu iki bağlantı noktası zaten bir kabloyla bağlı.',
  'error.CONNECTION_MISALIGNED':
    'Bacak yuvasıyla hizalı değil ({componentId} · {pinId}, sapma {distance} mm). Bağlantı uygulanmadı.',
  'error.WIRE_ENDPOINT_INVALID': 'Kablo ucu geçersiz.',
  'error.WIRE_ROUTE_INVALID': 'Kablo yolu geçersiz.',
  'error.WIRE_COLOR_INVALID': 'Kablo rengi geçersiz: {color}. Renk #rrggbb biçiminde olmalı.',
  'error.TRANSFORM_INVALID': 'Konum veya açı değeri geçersiz: {componentId}.',
  'error.COMMAND_INVALID': 'Komut uygulanamadı: {type} ({reason}).',
  'error.COMPONENT_LOCKED': 'Bileşen kilitli: {componentId}.',
  'error.PLACEMENT_COLLISION': 'Buraya yerleştirilemez: {componentId}, {otherId} ile çakışıyor.',
  'error.PLACEMENT_REQUIRES_HOST': 'Bu bileşen yalnızca uygun bir yuvaya takılarak yerleştirilebilir: {componentId}.',
  'error.PLACEMENT_TILT_NOT_ALLOWED': 'Bu bileşen yatırılamaz, dik durmalıdır: {componentId}.',
  'error.ASSET_PATH_UNSAFE': 'Güvenli olmayan varlık yolu reddedildi: {path} ({reason}).',
  'error.ASSET_LOAD_FAILED': '3B model yüklenemedi: {uri} ({reason}).',
  'error.ASSET_FORMAT_UNSUPPORTED': '3B model biçimi desteklenmiyor: {uri} ({reason}).',
  'error.ASSET_UNITS_UNSUPPORTED':
    '3B model birimi desteklenmiyor: {units}. glTF dosyaları metre kullanmalıdır ({definitionId}).',
  'error.ASSET_EMPTY': '3B modelde çizilecek geometri yok: {uri}.',
  'error.ASSET_SCALE_MISMATCH':
    '3B model ölçüsü tanımla uyuşmuyor: {uri}. Model {assetSize}, tanım {expectedSize} (oran {ratio}). Birimleri kontrol edin.',
  'error.ASSET_METADATA_MISSING': '3B modelde zorunlu NOTREDA üstverisi eksik: {uri} ({field}).',
  'error.ASSET_DEFINITION_MISMATCH':
    '3B model başka bir bileşene ait: {uri}. Beklenen {expected}, bulunan {actual}.',
  'error.ASSET_PIN_ANCHOR_MISSING': '3B modelde bağlantı noktası düğümü eksik: {pinId} ({node}) - {uri}.',
  'error.ASSET_PIN_ANCHOR_MISMATCH':
    '3B modeldeki bağlantı noktası tanımla uyuşmuyor: {pinId} ({node}, {reason}) - {uri}.',
  'error.ASSET_PIN_ANCHOR_UNKNOWN': '3B modelde tanımda olmayan bir bağlantı noktası var: {pinId} ({node}) - {uri}.',
  'error.ASSET_BINDING_NODE_MISSING': '3B modelde görsel bağlama düğümü eksik: {node} - {uri}.',
  'error.ENGINE_DISPOSED': '3B motor kapatılmış.',
  'error.ENGINE_NOT_MOUNTED': '3B görünüm henüz bir pencereye bağlanmadı.',
  'error.WEBGL_UNAVAILABLE': '3B grafik başlatılamadı (WebGL 2 kullanılamıyor): {reason}.',
  'error.SIMULATION_UNAVAILABLE': 'Simülasyon kullanılamıyor: simülasyon modülü bağlı değil.',
  'error.SIMULATION_STATE_INVALID': 'Simülasyon verisi geçersiz ({reason}).',
  'error.HISTORY_UNAVAILABLE': 'Geri alma geçmişi kullanılamıyor.',
} satisfies Record<RequiredKeys, string> & Record<string, string>;

export type MessageKey = keyof typeof tr;
export type LocaleMessages = Record<MessageKey, string>;
