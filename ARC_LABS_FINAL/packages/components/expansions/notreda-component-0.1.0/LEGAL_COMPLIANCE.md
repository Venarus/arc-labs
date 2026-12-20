# Hukuki uyum ve hizmet koşulları

İnceleme tarihi: 2026-12-02. Bu belge, proje geliştirilirken resmî kaynaklardan okunan koşulların özetidir ve
**hukuki danışmanlık değildir**. Hizmet koşulları değişebilir; üretime başlamadan önce bağlantıları kendiniz de
kontrol edin.

## 1. İncelenen resmî kaynaklar

| Konu | Kaynak |
|---|---|
| Google Colab kullanım kuralları ve sınırlar | research.google.com/colaboratory/faq.html |
| Colab ücretli hizmetleri ve bilgi işlem birimleri | colab.research.google.com/signup · colab.research.google.com/signup/pricing |
| Blender lisansı | blender.org/about/license |
| Blender sürümleri ve indirme sunucusu | blender.org/download · download.blender.org/release (5.3.0 ve 5.2.5 arşivleri ile `.sha256` dosyalarının varlığı 2026-12-02'de sınandı) |
| Anthropic koşulları ve kullanım politikası | anthropic.com/legal |

## 2. Google Colab

**Okunan kurallar (özet).** Colab'de şunlar yasaktır ya da kısıtlıdır: dosya barındırma, medya sunma ve Colab ile
etkileşimli hesaplama dışındaki web hizmetleri; torrent; uzak vekil sunucular; kripto para madenciliği; hizmet
engelleme saldırıları; parola kırma; kullanım sınırlarını aşmak için birden çok hesap kullanma; derin sahte içerik
üretimi; kuralları dolanmak için kapsayıcı kullanımı. Ücretsiz katmanda ayrıca SSH, uzak masaüstü ve web arayüzü
sunma yasaktır. Bilgi işlem birimleri (CU) satın alınır, 90 gün sonra sona erer ve harcama kaynak panelinde
gösterilir. Çalışma zamanları en çok 12 saat (Pro+ arka plan yürütmesinde 24 saate kadar) sürer, boşta kalan
oturumlar sonlandırılabilir ve belirli bir GPU türü garanti edilmez. Google saatlik CU tüketim oranlarını resmî
olarak yayımlamaz.

**Projenin uyum önlemleri.**

- Defter yalnızca resmî Colab arayüzünde, kullanıcının elle çalıştırmasıyla çalışır. Dosya yükleme
  `google.colab.files.upload`, Drive bağlama `google.colab.drive.mount` (tarayıcıda kullanıcı onayı) ile yapılır.
- **Oturumu yapay olarak açık tutan hiçbir kod yoktur**: tarayıcı betiği, sahte etkileşim, zamanlayıcıyla tıklama,
  tünel, uzak masaüstü, SSH ya da hesap değiştirme bulunmaz. `tests/test_notebook_ui.py` bu kalıpları defterde ve
  tüm Python dosyalarında arar ve bulursa testi başarısız kılar.
- İzleme paneli defterin içinde, ipywidgets ile çalışır; ayrı bir web sunucusu ya da dışarıya açık pano yoktur.
- "Canlı izleme" hücresi yalnızca gerçek bir üretim sürerken çalışır ve üretim bitince kendiliğinden sona erer.
  Colab oturumu sonlandırırsa sistem buna direnmez; kullanıcı yeniden bağlanıp **Kaldığı Yerden Devam Et** ile sürdürür.
- Tek hesap, tek oturum. Kota ya da sınır aşmaya yönelik hiçbir yol kullanılmaz.
- İş yükü etkileşimli hesaplamadır (3B model üretimi ve doğrulama); madencilik, sunuculuk ya da yasaklı başka bir
  kullanım içermez.
- **CU bütçesi**: sistem canlı bakiyeyi okuyamaz ve okumaya çalışmaz. Bakiye yalnızca kullanıcının girdiği
  değerlerden bilinir; harcama hızı iki giriş arasındaki farktan hesaplanır ve arayüzde "tahmin" olarak
  etiketlenir. Plan tavanı 220 CU, rezerv 20 CU'dur ve yalnızca kullanıcının açık onayıyla değiştirilir. Sistem
  hiçbir koşulda satın alma yapmaz, ödeme bilgisi istemez. Kesin bir harcama tavanı garanti edilmez.
- Hesap parolası, çerez, oturum belirteci ya da API anahtarı istenmez ve saklanmaz.

## 3. Blender

Blender GNU GPL v3 veya sonrası ile lisanslıdır. Blender Vakfı'nın açıklamasına göre Blender ile üretilen
çıktılar (modeller, .blend dosyaları, render'lar, dışa aktarımlar) kullanıcıya aittir; `bpy` API'sini kullanan
Python betikleri ise dağıtılacaksa GPL uyumlu olmalıdır. Bu nedenle `blender/` klasörü GPL-3.0-or-later olarak
işaretlenmiştir (bkz. `LICENSE_NOTICES.md`). Blender yalnızca resmî indirme sunucusundan alınır; arşivin SHA-256
özeti aynı klasörde yayımlanan resmî `.sha256` dosyasıyla karşılaştırılır, uyuşmazsa kurulum durdurulur.

## 4. Anthropic ve Claude

Bu proje yapay zekâ desteğiyle (Claude) yazılmıştır. Anthropic koşullarına göre çıktılar üzerindeki haklar
koşullara uymak kaydıyla kullanıcıya bırakılır; **çıktıların doğruluğunu bağımsız olarak doğrulamak kullanıcının
sorumluluğundadır**. Kullanım politikası fikrî mülkiyet ihlalini ve başka hizmetlerin koşullarını dolanmayı
yasaklar. Buna göre:

- Katalogdaki her kayıt `provenance.authoring = "ai_assisted"` ve
  `technical_verification.status = "pending_review"` olarak işaretlidir. Bir insan üretici belgesiyle
  karşılaştırıp `review_tool.py` ile kaydetmeden hiçbir kayıt "doğrulandı" sayılmaz.
- Emin olunamayan uç yerleşimleri olan kayıtlar karantinaya alınmıştır (bkz. `COMPLETION_REPORT.md`).
- Üretilen çalışma zamanı sistemi Claude ya da Anthropic API'si kullanmaz; API anahtarı gerekmez.

## 5. Teknik belgeler ve varlık kullanım hakları

- **Veri sayfaları ve ürün belgeleri** yayıncılarının telifli eserleridir. Projede bu belgelerin metni, çizimi,
  tablosu ya da görseli kopyalanmamış; yalnızca belge adı, numarası ve varsa resmî bağlantısı kaynak olarak
  gösterilmiştir. Pin adları, anma değerleri ve kılıf ölçüleri olgusal bilgidir.
- **3B modeller** üreticilerin STEP/CAD dosyalarından, ticari model kütüphanelerinden ya da taramalardan
  **türetilmemiştir**; tümü bu projeye özgü parametrik şablonlarla, kılıf standartlarındaki anma ölçülerinden
  üretilir. Doku ya da logo kullanılmaz.
- **Markalar** yalnızca parçayı tanımlamak için, logosuz ve onay izlenimi vermeden kullanılır.

## 6. Türk hukuku açısından değerlendirme (bilgilendirme)

- **5846 sayılı Fikir ve Sanat Eserleri Kanunu**: Yazılım ve belgeler eser korumasından yararlanır; başkasının
  eserini (veri sayfası metni, çizim, CAD modeli) izinsiz çoğaltmak ihlaldir. Proje bu tür içerikleri kopyalamaz.
  Kanun'un Ek 8. maddesi veri tabanı yapımcısına ayrı bir koruma tanır; bu nedenle katalog, üçüncü taraf bir
  parça veri tabanının bütününün ya da önemli bir bölümünün aktarımıyla değil, tek tek belgelere atıfla derlenmiştir.
- **6769 sayılı Sınai Mülkiyet Kanunu**: Tescilli markanın, ürünün ne olduğunu ya da kullanım amacını belirtmek
  için dürüstçe kullanılması marka hakkının kapsamı dışındadır; proje markaları bu sınırda kullanır. Tasarım
  koruması bakımından modeller, standart kılıfların teknik işlevin zorunlu kıldığı genel biçimlerini anma
  ölçülerinden yeniden kurar; belirli bir üreticinin ayırt edici ürün görünümünü kopyalamayı amaçlamaz. Yine de
  cihaz gövdeleri (ölçü aletleri, geliştirme kartları) ticari bir üründe kullanılmadan önce hukuki görüş
  alınması önerilir.
- **6102 sayılı Türk Ticaret Kanunu (haksız rekabet)**: Yanıltıcı beyandan kaçınmak için doğrulanmamış teknik
  veriler açıkça etiketlenmiş, uyumluluk iddiasında bulunulmamıştır.
- **6698 sayılı Kişisel Verilerin Korunması Kanunu**: Sistem kişisel veri işlemez. Tek istisna, inceleme
  kaydına (`catalog/reviews.json`) yazılan inceleyen adıdır; bu ad yalnızca kaydı giren kişinin kendi isteğiyle
  girilir ve paketle birlikte dağıtılabileceği için takma ad ya da kurum adı kullanılabilir.
- Üretilen modeller ve veriler güvenlik açısından kritik tasarım kararlarında tek başına dayanak yapılmamalıdır;
  şebeke gerilimiyle çalışan parçalar için üretici belgeleri ve ilgili standartlar esas alınmalıdır.

## 7. Kullanıcının sorumlulukları

1. Colab'i kendi hesabınızla, resmî arayüzden ve güncel koşullara uygun kullanın; bakiyenizi kendiniz izleyin.
2. Bileşen verilerini kullanmadan önce üretici belgeleriyle doğrulayın ya da doğrulatın.
3. `blender/` klasörünü dağıtırsanız GPL-3.0-or-later koşullarını yerine getirin.
4. Paketi NOTREDA Labs'e eklemeden önce çakışma denetimini uygulamanın gerçek kataloğuyla çalıştırın.
