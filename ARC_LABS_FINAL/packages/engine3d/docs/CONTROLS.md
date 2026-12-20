# Çalışma alanı denetimleri / Workspace controls

Mouse and keyboard reference of the 3D workspace as implemented in
`src/interaction/InputManager.ts`, `src/interaction/InteractionController.ts` and
`src/engine/Engine3D.ts`. Keyboard shortcuts act while the viewport has the keyboard focus
(click into it, or use the toolbars, which keep the focus there).

**NOTREDA Labs uygulamasının içinde / Inside the NOTREDA Labs application (`@notreda/core`).**
Araçları, görünümleri, yakınlaştırmayı ve ızgarayı çekirdeğin kendi düğmeleri yönetir. Araç
kısayolları (S, T, D, K) orada kapalıdır, çünkü çekirdeğin araç çubuğu onları izleyemez;
aşağıdaki diğer fare ve klavye denetimleri 3D görünüm odaktayken aynen çalışır. Çekirdeğin
*Kaydır* ve *Yörünge* araçlarında sol tuş kamerayı kaydırır / döndürür ve hiçbir şey seçilmez.
The tools, views, zoom and grid are driven by the core's own buttons. Tool shortcuts (S, T,
D, K) are switched off there, because the core's toolbar could not follow them; the other
mouse and keyboard controls below work unchanged while the 3D view has the focus. With the
core's *Kaydır* (pan) and *Yörünge* (orbit) tools the primary button moves the camera and
nothing is selected.

## Fare / Mouse

| Girdi / Input | Türkçe | English |
|---|---|---|
| Sol tuş / primary button | Etkin aracın işlemi: seç, sürükle, yerleştir, bağla | Action of the active tool: select, drag, place, connect |
| Sağ tuşla sürükleme / secondary drag | Kamerayı döndür | Orbit the camera |
| Shift + sağ tuşla sürükleme | Kamerayı kaydır | Pan the camera |
| Orta tuşla sürükleme / middle drag | Kamerayı kaydır | Pan the camera |
| Shift + orta tuşla sürükleme | Kamerayı döndür | Orbit the camera |
| Tekerlek / wheel | İmlecin altındaki noktaya doğru yakınlaştır / uzaklaştır | Zoom towards the point under the pointer |
| Sağ tık (sürüklemeden) / secondary click | Süren işlemi iptal et (yerleştirme, kablo) | Cancel the operation in progress (placement, wire) |
| Çift tık (kablo üzerinde) / double click on a wire | Yönlendirme noktası ekle | Insert a routing point |

## Araçlar / Tools

### Seç (S) - Select

| Girdi | Sonuç / Result |
|---|---|
| Bileşene veya kabloya tıklama | Onu seçer / selects it |
| Shift veya Ctrl + tıklama | Seçime ekler ya da seçimden çıkarır / adds to or removes from the selection |
| Boş alana tıklama | Seçimi temizler / clears the selection |
| Boş alanda sürükleme | Dikdörtgen içindeki bileşenleri ve kabloları seçer / rectangle selection |
| Bileşeni sürükleme | Taşır; bacaklar uygun yuvalara oturur, aksi halde ızgaraya yapışır / moves it; pins seat in compatible sockets, otherwise the grid applies |
| Alt basılıyken sürükleme | Yakalama kapalı / snapping off |

### Taşı (T) - Move

Seç aracındaki sürükleme gibi; ayrıca **Shift** basılıyken bileşen dikey eksende taşınır.
Like dragging with the select tool; in addition **Shift** moves along the vertical axis.

### Döndür (D) - Rotate

Bileşeni sürüklemek onu dikey eksen etrafında 15° adımlarla çevirir. **Shift**: 1° adım.
**Alt**: adımsız. Dragging turns the component about the vertical axis in 15° steps;
**Shift** gives 1° steps, **Alt** turns stepping off.

### Kablo Bağla (K) - Connect wire

| Girdi | Sonuç / Result |
|---|---|
| Bağlantı noktasına tıklama | Kabloyu başlatır / starts a wire |
| Boş alana tıklama | Yönlendirme noktası ekler / adds a routing point |
| Uyumlu bağlantı noktasına tıklama | Kabloyu tamamlar / completes the wire |
| Backspace / Delete | Son yönlendirme noktasını siler; nokta yoksa kabloyu iptal eder / removes the last routing point, or cancels when there is none |
| Esc, sağ tık, "Bağlantıyı İptal Et" | Tamamlanmamış kabloyu iptal eder / cancels the unfinished wire |

Uyumlu noktalar yeşil, uyumsuz ya da dolu noktalar kırmızı halka ile ve nedenini söyleyen
bir etiketle gösterilir. Compatible connection points are marked with a green ring,
incompatible or occupied ones with a red ring and a label that states the reason.

### Seçili kablonun tutamaçları / Handles of the selected wire

Tek bir kablo seçiliyken (Seç, Taşı veya Döndür aracında) / with exactly one wire selected:

| Tutamaç / Handle | Sürükleme / Drag |
|---|---|
| Uç / end | Başka bir bağlantı noktasına bırakılırsa yeniden bağlar; boşluğa bırakılırsa ucu ayırır / reconnects on another connection point, disconnects when dropped on free space |
| Yönlendirme noktası / routing point | Yatay düzlemde taşır; **Shift** ile yüksekliğini değiştirir / moves it horizontally; **Shift** changes its height |
| Küçük ara tutamaç / small span handle | Yeni yönlendirme noktası ekler / inserts a routing point |

Bir yönlendirme noktasına tıklamak onu etkin yapar; **Delete** etkin noktayı siler.
Clicking a routing point makes it active; **Delete** removes the active point.

## Klavye / Keyboard

| Tuş / Key | Türkçe | English |
|---|---|---|
| S, T, D, K | Seç, Taşı, Döndür, Kablo Bağla | Select, move, rotate, wire tool |
| R / Shift + R | Seçimi 90° saat yönünde / tersine döndür (yerleştirirken önizlemeyi döndürür). Yerleştirirken R’ye basılana kadar önizleme, bacakları aynı şeride düşüren ya da oturmayan yönden kendiliğinden çeyrek tur döner | Rotate the selection by 90° clockwise / counter-clockwise (rotates the preview while placing). Until R is pressed while placing, the preview turns by a quarter turn on its own where the heading has no seat or joins pins through one strip |
| Delete, Backspace | Etkin yönlendirme noktasını, yoksa seçimi sil | Delete the active routing point, otherwise the selection |
| Ctrl + Z | Geri al | Undo |
| Ctrl + Y, Ctrl + Shift + Z | Yinele | Redo |
| Ctrl + D | Çoğalt | Duplicate |
| Ctrl + A | Tümünü seç | Select all |
| Ok tuşları / arrow keys | Seçimi bir ızgara adımı kaydır; seçim yoksa kamerayı kaydır | Nudge the selection by one grid step; pan the camera when nothing is selected |
| Shift + ok tuşları | Kamerayı döndür | Orbit the camera |
| Esc | Süren işlemi iptal et; yoksa seçimi temizle | Cancel the operation in progress, otherwise clear the selection |
| 7 / 1 / 3 / 9 | Üst / Ön / Yan / İzometrik görünüm | Top / front / side / isometric view |
| 5 | Perspektif ↔ Ortografik | Toggle perspective / orthographic |
| 0 | Kamerayı sıfırla | Reset the camera |
| F | Seçilene odaklan | Focus the selection |
| H, Home | Tümünü sığdır | Fit all |
| + / = ve - | Yakınlaştır / uzaklaştır | Zoom in / out |

## Durum çubuğu / Status bar

Bağımsız önizlemenin alt kenarındaki çubuk (soldan sağa): son ileti, işaretçinin altındaki
bağlantı noktası veya etkin araç, çizim bilgisi ve simülasyon durumu.
The bar at the bottom of the standalone preview shows (from left to right): the latest
message, the connection point under the pointer or the active tool, rendering information and
the simulation status.

| Gösterim / Text | Türkçe | English |
|---|---|---|
| `75 FPS · 13,3 ms · 28 çizim · 11.388 üçgen` | Görüntü çiziliyor: son bir saniyede art arda çizilen kareler arasındaki ortalama süre ve bundan hesaplanan kare hızı; son karenin çizim çağrısı ve üçgen sayısı | Frames are being drawn: mean time between consecutive frames of the last second and the frame rate derived from it; draw calls and triangles of the latest frame |
| `Boşta: istek üzerine çizim · …` | Görüntü değişmediği için kare çizilmiyor (son bir saniyede 10 kareden az) | Nothing changes, so no frames are drawn (fewer than 10 during the last second) |
| `Simülasyon: bağlı değil` | Simülasyon modülü bağlı değil; hiçbir elektriksel değer hesaplanmaz | No simulation module is connected; no electrical value is computed |
| `Elle görsel test etkin (simülasyon değil)` | Görsel durum elle verildi; elektriksel bir sonuç değildir | A visual state was set by hand; it is not an electrical result |

## Sınırlar / Limits

- Kamera tezgâhın altına inemez ve ters dönemez (kutup açısı 0° - 90°); uzaklık 12 mm ile
  6000 mm arasındadır. The camera cannot go below the bench or flip over; the distance stays
  between 12 mm and 6000 mm.
- Tam ön ve yan görünümlerde (90°) fare ışını tezgâha paralel olduğundan bileşen yerleştirme
  ve taşıma yapılamaz; üst, izometrik veya perspektif görünümü kullanın. In exact front and
  side views the pointer ray is parallel to the bench, so placing and moving components is
  not possible there; use the top, isometric or perspective view.
- Dokunmatik ekran hareketleri (iki parmakla yakınlaştırma) desteklenmez. Touch gestures
  (pinch zoom) are not supported.
- Alttan görünüm yoktur; çekirdek bunu isterse bir ileti gösterilir ve kamera yerinde kalır.
  There is no view from below; when the core asks for it, a message is shown and the camera
  stays where it is.
