# Lisans bildirimleri

Son güncelleme: 2026-12-02. Bu belge bilgilendirme amaçlıdır; hukuki danışmanlık değildir.

## 1. Bu projenin kendi içeriği

| İçerik | Durum |
|---|---|
| `blender/` (Blender Python betikleri) | Blender'ın `bpy` API'sini kullandığı için **dağıtılacaksa GPL-3.0-or-later ile uyumlu** olmak zorundadır. Bu projede **GPL-3.0-or-later** olarak işaretlenmiştir: her dosyanın başında `SPDX-License-Identifier: GPL-3.0-or-later` satırı, klasörde lisansın tam metni (`blender/COPYING`, gnu.org'dan alınmış değiştirilmemiş kopya) bulunur. |
| `scripts/`, `catalog/`, `tests/`, `contracts/`, defter ve belgeler | `bpy` içe aktarmaz; Blender'ı ayrı bir süreç olarak çalıştırır. Lisansını proje sahibi belirler. Belirlenene kadar tüm hakları proje sahibine aittir. Tek bir lisansla dağıtmak isterseniz GPL-3.0-or-later seçmek en yalın yoldur. |
| Üretilen GLB modelleri ve PNG küçük resimler | Blender Vakfı'nın lisans açıklamasına göre Blender ile üretilen çıktılar (modeller, render'lar, dışa aktarımlar) **kullanıcıya aittir** ve GPL kapsamına girmez. Geometri bu projeye özgü parametrik şablonlardan üretilir; üçüncü taraf CAD modeli, doku ya da tarama verisi kullanılmamıştır. |
| JSON üst verisi | Derleme proje sahibine aittir. İçindeki pin adları, anma değerleri ve ölçüler olgusal teknik bilgidir; atıf yapılan belgelerin metni, çizimi ya da tablosu kopyalanmamıştır. |

Üretilen her üst veri dosyasının `license` ve `provenance` alanları bu durumu bileşen bazında tekrarlar.

## 2. Üçüncü taraf yazılımlar

| Yazılım | Lisans | Bu projedeki kullanım |
|---|---|---|
| Blender (5.3.0 sınandı; 5.2.5 yedek) | GNU GPL v3 veya sonrası | Arka planda (`--background`) çalıştırılır; kaynak kodu değiştirilmez, yeniden dağıtılmaz. Colab'de resmî sunucudan indirilir ve SHA-256 ile doğrulanır. |
| Blender ile gelen glTF içe/dışa aktarma eklentisi (io_scene_gltf2) | Blender ile birlikte dağıtılır (GPL uyumlu) | GLB dışa aktarma ve küçük resim için yeniden içe alma |
| Blender ile gelen Cycles | Apache-2.0 | Küçük resim render'ı |
| Blender'ın yerleşik yazı tipi (Bfont, DejaVu / Bitstream Vera türevi) | Serbest yazı tipi lisansı (Bitstream Vera / DejaVu koşulları) | İşaretleme yazıları ağ geometrisine dönüştürülür; yazı tipi dosyası dağıtılmaz |
| Python | PSF License | Çalışma ortamı |
| psutil (isteğe bağlı) | BSD-3-Clause | Kaynak ölçümü |
| NumPy (isteğe bağlı) | BSD-3-Clause | GLB köşe verisi okuma |
| Pillow (isteğe bağlı) | MIT-CMU (HPND) | Küçük resim denetimi, görsel denetim sayfaları |
| ipywidgets (isteğe bağlı) | BSD-3-Clause | Defter içi izleme paneli |
| NVIDIA sürücüleri, CUDA, OptiX | NVIDIA lisans koşulları | Yalnızca Colab'in ya da bilgisayarın sağladığı kurulu sürüm kullanılır; proje bunları dağıtmaz |

Bu paketlerin hiçbiri proje klasörüne kopyalanmamış ya da pakete eklenmemiştir. Sürümlerin güncel lisans metinleri
için ilgili projelerin resmî sayfalarına bakınız.

## 3. Biçimler ve standartlar

- **glTF 2.0 / GLB**: Khronos Group'un açık, telifsiz kullanılabilen belirtimi.
- **JSON Schema** (2020-12 sözdizimi): açık belirtim.
- Kılıf adları (DIP, SOIC, TO-220, QFN…) JEDEC, EIAJ/JEITA ve IEC'nin yayımladığı standart adlandırmalardır; bu
  projede yalnızca adları ve yaygın anma ölçüleri kullanılmış, standart metinleri kopyalanmamıştır.

## 4. Markalar

Üretici adları ve parça numaraları (ör. Texas Instruments, STMicroelectronics, Microchip, Arduino, Raspberry Pi,
Espressif, Fluke, Rigol ve diğerleri) sahiplerinin markalarıdır ve yalnızca **parçayı tanımlamak** için kullanılır.
Modellerde üretici logosu bulunmaz; gövde üzerindeki yazılar yalnızca parça numarası ve değer işaretleridir.
Bu proje anılan üreticilerle bağlantılı değildir ve onların onayını taşımaz.

## 5. Teknik belgeler

Her bileşenin `references` alanında dayanılan belge (veri sayfası, ürün sayfası, standart) yayıncısı ve başlığıyla
belirtilir. Belgelerin telif hakları yayıncılarına aittir. Projeye bu belgelerin kopyası, çizimi, tablosu ya da
3B modeli eklenmemiştir; yalnızca belge adı ve varsa resmî bağlantısı yer alır.

## 6. Paketle birlikte verilmesi gerekenler

Kütüphane paketi (`exports/*.zip`) bu belgeyi `docs/LICENSE_NOTICES.md` olarak, yeniden üretim için gereken tüm
kaynağı da `source/` altında içerir. `blender/` klasörünü üçüncü kişilere dağıtırsanız GPL-3.0-or-later
koşullarını (lisans metnini eklemek, kaynak kodu sunmak, değişiklikleri belirtmek) yerine getirmeniz gerekir.
