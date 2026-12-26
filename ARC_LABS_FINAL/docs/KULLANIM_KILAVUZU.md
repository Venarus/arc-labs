# Arc Labs — Kullanım Kılavuzu

Sürüm 0.15.0 (ön sürüm). Bu kılavuz, uygulamayı ilk kez açan birinin bir devreyi tezgâhta kurup
simüle etmesini, şemasını görmesini, kartını çizmesini ve üretim dosyalarını almasını anlatır.
Buradaki bütün ekran görüntüleri çalışan uygulamadan, otomatik uçtan uca testler sırasında
alınmıştır.

> Simülasyon sonuçları ve tasarım kuralı denetimleri bir yardımcıdır; gerçek bir devrenin
> elektriksel güvenliği ya da bir kartın üretilebilirliği için **garanti değildir**.
> Sınırlamaların tam listesi: [KNOWN_LIMITATIONS.md](../KNOWN_LIMITATIONS.md).

## İçindekiler

1. [Kurulum ve başlatma](#1-kurulum-ve-başlatma)
2. [Karşılama ekranı ve projeler](#2-karşılama-ekranı-ve-projeler)
3. [Arayüz](#3-arayüz)
4. [3D Tasarım: devreyi tezgâhta kurmak](#4-3d-tasarım-devreyi-tezgâhta-kurmak)
5. [Bileşen kütüphanesi](#5-bileşen-kütüphanesi)
6. [Simülasyon](#6-simülasyon)
7. [Ölçü aletleri](#7-ölçü-aletleri)
8. [Arduino programı çalıştırmak](#8-arduino-programı-çalıştırmak)
9. [Şematik](#9-şematik)
10. [PCB Tasarımı](#10-pcb-tasarımı)
11. [3D PCB ve üretim dosyaları](#11-3d-pcb-ve-üretim-dosyaları)
12. [Dışa ve içe aktarma](#12-dışa-ve-içe-aktarma)
13. [Ayarlar](#13-ayarlar)
14. [Klavye ve fare](#14-klavye-ve-fare)
15. [Sık karşılaşılan durumlar](#15-sık-karşılaşılan-durumlar)
16. [Komut paleti, yerleşimler, geçmiş ve çizim çıktısı](#16-komut-paleti-yerleşimler-geçmiş-ve-çizim-çıktısı)
17. [Araçlar](#17-araçlar)

## 1. Kurulum ve başlatma

| Yol | Ne yapılır |
| --- | --- |
| Kurulum programı | `Arc-Labs-Setup-0.15.0-x64.exe` çalıştırılır. Kurulum kullanıcıya özeldir, yönetici hakkı istemez; Başlat menüsüne kısayol ekler ve `.arclabs` dosyalarını uygulamayla ilişkilendirir. Dosya **imzasız** olduğundan Windows SmartScreen “bilinmeyen yayıncı” uyarısı gösterebilir |
| Taşınabilir sürüm | `Arc-Labs-0.15.0-x64-portable.zip` bir klasöre açılır, `Arc Labs.exe` çalıştırılır. Kurulum gerekmez |
| Kaynaktan | `npm ci`, `npm run build`, `npm start` (bkz. [GELISTIRICI_KILAVUZU.md](GELISTIRICI_KILAVUZU.md)) |

Gereksinim: Windows 10 ya da 11, 64 bit (0.15.0 Windows 11 üzerinde denenmiştir; 0.11.x Windows 10 22H2’de denenmişti). Node.js, Blender ya da
başka bir program gerekmez; yazdığınız Arduino programını **gerçek bir karta** yüklemek için Arduino IDE’nin kurulu olması
gerekir (§17). Kurmadan denemek için [tarayıcı sürümü](https://venarus.github.io/arc-labs/) vardır.

**İnternet.** Uygulama kendiliğinden hiçbir yere bağlanmaz; telemetri yoktur. İnterneti ya da ağı yalnızca siz bir düğmeye
basınca kullanan bölümler şunlardır: topluluk galerisi (GitHub), alışveriş listesindeki mağaza aramaları (tarayıcınızda
açılır), Arduino kitaplığı ve kart paketi kurma (Arduino’nun aracı indirir), birlikte çalışma (yalnızca yerel ağınız) ve açıp
ayarladıysanız dil modeli. Paylaşım bağlantısı devrenin tamamını taşır: göndermediğiniz sürece kimseye gitmez, ama
gönderdiğiniz kişi devrenin ve programın tümünü görür. Ayarlar, günlükler ve kurtarma kopyaları yalnızca bu bilgisayarda
tutulur (konumu: Ayarlar › Gizlilik › “Uygulama verileri”).

## 2. Karşılama ekranı ve projeler

![Karşılama ekranı](screenshots/urun-20-karsilama-ornekler.png)

- **Yeni Proje** (Ctrl+N): ad verip boş bir tezgâhla başlarsınız.
- **Proje Aç** (Ctrl+O): bir `.arclabs` dosyası seçersiniz (önceki sürümlerin `.notreda` dosyaları da açılır). Dosya bozuksa ya da daha yeni bir
  sürümle kaydedilmişse açılmaz; nedeni Türkçe olarak söylenir ve dosyanıza dokunulmaz.
  **Önceki sürümle kaydedilmiş bir proje** kendi bileşen tanımlarını taşır. Açılırken bu tanımlar,
  devreyi değiştiremeyeceği durumda kütüphanedeki güncel hâliyle yenilenir (aynı bacaklar, aynı iç
  bağlantılar, aynı simge ve ayak izi): böylece eski projenizdeki butona da 3D modelinden
  basabilirsiniz. Bağlantılar, değerler ve yerleşim değişmez; hangi bileşenlerin yenilendiği
  Mesajlar panelinde yazar ve dosyanız, projeyi kaydedene kadar olduğu gibi kalır. Yenilenemeyen
  bir parça da orada adıyla söylenir: güncel tanımı için parçayı silip kütüphaneden yeniden ekleyin.
- **Son Projeler**: son açtıklarınız; ilk dördü görünür, gerisi **… proje daha göster** ile açılır. Dosyası taşınmış olanlar işaretlenir.
- **Devre Kütüphanesi** (Ctrl+L): 226 hazır eğitim devresi; aşağıda anlatılır.
- **Örnek Devreler**: resimleriyle altı hazır proje. Örnekler kopya olarak açılır; kaydettiğinizde kendi dosyanız olur.

| Örnek | İçinde ne var |
| --- | --- |
| Buton ile LED | 9 V pil, buton, 470 Ω direnç, kırmızı LED; şeması ve yönlendirilmiş kartı hazır |
| Gerilim Bölücü | 10 kΩ / 4,7 kΩ; multimetre ve DC taraması için uygun |
| RC Şarj Devresi | 10 kΩ + 100 µF; geçici durum analizi ve osiloskop ayarlı |
| Arduino ile Yanıp Sönen LED | Arduino Uno, D13’te LED; canlı simülasyon ve derlenmiş örnek program yüklü |
| Park Sensörü | HC-SR04, dört haneli gösterge, üç LED, buzzer ve düzenlenebilir Arduino programı. Çalışırken **Kontroller** sekmesinden engel mesafesini kaydırın |
| Akıllı İstasyon | DHT22, OLED ekran, 12 LED’li halka, servo, potansiyometre, buton ve buzzer; hepsi tek programda |

### Devre Kütüphanesi

![Devre Kütüphanesi](screenshots/urun-48-devre-kutuphanesi.png)

Karşılama ekranındaki **Devre Kütüphanesi** düğmesi, **Dosya › Devre Kütüphanesi…** ya da **Ctrl+L**
kütüphaneyi açar: 14 konuda 226 devre.

| Ne | Nasıl |
| --- | --- |
| Konu seçmek | Soldaki listeden: Temel DC Devreleri, Ölçme ve Laboratuvar Aletleri, LED / Buton / Anahtarlar, Kondansatör ve Bobin, AC Devreler ve Süzgeçler, Diyot Uygulamaları, Transistörlü Devreler, İşlemsel Yükselteçler, 555 Zamanlayıcı, Güç Kaynakları, Sayısal Elektronik, Sensör Devreleri, Motor / Röle / Güç Elemanları, Arduino Uygulamaları. Her konunun yanında o an listelenen devre sayısı yazar |
| Düzey seçmek | **Başlangıç** (42 devre), **Orta** (90), **İleri** (94) |
| Aramak | Arama kutusu başlığa, özete, konuya, anahtar sözcüklere ve malzeme listesine bakar (`555`, `kondansator`, `lm358`, `10 kΩ`). Türkçe harf ve büyük/küçük harf fark etmez; başlığında geçen devreler önce gelir |
| İncelemek | Listeden bir devre seçin: sağda açıklaması, **Deneyin** adımları, **Doğrulanmış sonuçlar** tablosu ve **Malzemeler** listesi görünür |
| Açmak | **Devreyi Aç**. Devre **kopya olarak** açılır: istediğiniz gibi değiştirin, kaydettiğinizde kendi dosyanız olur. Kaydedilmemiş bir çalışmanız varsa önce o sorulur |

**Doğrulanmış sonuçlar** tablosu her büyüklük için el hesabıyla bulunan **beklenen** değeri,
**simülasyonun** verdiği değeri ve hesabın formülünü gösterir; kabul edilen tolerans, simülasyon
değerinin üzerine gelindiğinde görünür. Bu değerler
kütüphane hazırlanırken karşılaştırılmıştır; tablo, devrenin teslim edildiği hâlini anlatır
(bir değeri değiştirdiğinizde tablo yeniden hesaplanmaz — simülasyonu çalıştırıp yeni sonucu
kendiniz görürsünüz).

![Kütüphaneden açılan devre tezgâhta](screenshots/urun-49-kutuphane-devresi-3d.png)

Açılan devre tezgâhta kuruludur: parçalar breadboard’a takılı, kablolar çekili, analiz ayarı seçili.
**Simülasyon** sekmesine geçip **Çalıştır**’a basmak yeterlidir. Devrenin açıldığı analiz türü
ayrıntı panelinde yazar: 107 devre **canlı** çalışır (butona basar, potansiyometreyi çevirir, sonucu
anında görürsünüz), diğerleri DC çalışma noktası, geçici durum, AC ya da DC taramasıyla açılır.
Her devrenin **şeması** kendiliğinden çizilir ve devre **PCB Tasarımı**nda birkaç tıkla karta
götürülebilir (§10).

| | |
| --- | --- |
| ![Osiloskopta](screenshots/urun-50-kutuphane-devresi-osiloskop.png) | ![Şeması](screenshots/urun-51-kutuphane-devresi-sematik.png) |

Kütüphanedeki devreler bu uygulama için yazılmıştır; arayüz İngilizceye alındığında metinleri, sonuçları ve
formülleri de İngilizce görünür. Devreleri sırayla çalışmak için **Araçlar › Dersler**i kullanın (§17). Beklenen değerler
uygulamadaki parça modelleriyle hesaplanır (pilin iç direnci, LED’in ileri gerilimi …): gerçek bir
breadboard’da ölçeceğiniz değer, parçaların toleransı kadar farklı olur.

### Kaydetme, kurtarma, geri alma

**Kaydetme.** Kaydet (Ctrl+S) ve Farklı Kaydet (Ctrl+Shift+S). Kayıt atomiktir: yeni içerik önce
geçici bir dosyaya yazılıp doğrulanır, sonra asıl dosyanın yerine geçer; önceki sürüm aynı
klasörde `.bak` olarak saklanır. Bir proje dosyası devrenin tamamını taşır: bileşenler ve
tanımları, 3D konumlar, kablolar, ağlar, şema, kart, simülasyon ayarları, ölçü aleti ayarları ve
yüklenen Arduino programı. Dosyayı başka bir bilgisayara kopyalamak yeterlidir.

**Otomatik kaydetme ve kurtarma.** Kaydedilmemiş değişiklikler için düzenli aralıklarla kurtarma
kopyası yazılır. Uygulama beklenmedik biçimde kapanırsa bir sonraki açılışta “Otomatik kurtarma”
penceresi çalışmanızı geri getirmeyi önerir. Otomatik kaydetmenin proje dosyanızı da güncellemesi
isteğe bağlıdır (Ayarlar › Proje ve Kayıt).

**Geri al / yinele.** Ctrl+Z ve Ctrl+Y bütün çalışma alanlarında tek bir geçmişi kullanır:
tezgâhta, şemada ve kartta yaptıklarınız yapıldıkları sırayla geri alınır.

## 3. Arayüz

### Sade ve ayrıntılı görünüm

Uygulama **sade görünümle** açılır. Durum çubuğunun sağ ucundaki **Sade / Ayrıntılı** anahtarı (ya da Görünüm menüsü, Ayarlar › Görünüm)
görünümü değiştirir; seçiminiz hatırlanır. İki görünüm aynı projeyi gösterir ve aynı işlevlere sahiptir.

![Sade görünümde boş tezgâh](screenshots/urun-80-sade-bos-tezgah.png)

| Sade görünümde | Nasıl kullanılır |
| --- | --- |
| **Başlangıç kartı** | Boş tezgâhta *Breadboard koy*, *Arduino ile başla* ya da *Hazır devre aç* |
| **Sık kullanılanlar** | Resme tıklayıp tezgâhta yerine tıklayın ya da resmi sürükleyip bırakın. Bütün parçalar altındaki listede ve aramadadır |
| **Çalıştır** | Sağ üstteki tek düğme. Devre çalışırken yerinde Duraklat ve Durdur vardır |
| **Sıradaki adım** | Tezgâhın altındaki satır yeni devrede ne yapılacağını söyler; × ile kapanır, Ayarlar › Yol gösterici ipuçları ile geri açılır |
| **Özellik kartı** | Bir parçaya ya da kabloya tıklayınca sağda açılır; numara, konum, pinler ve bağlantılar *Ayrıntılar* altındadır. Kablo aracı seçiliyken gösterilmez |
| **Ölçü aletleri** | Simülasyon alanında tek menü: multimetre, osiloskop, fonksiyon üreteci, güç kaynağı, lojik analizör |
| **Analiz** | Analiz türü ve ayarları bu düğmenin arkasındadır. Sade görünümde oluşturulan proje canlı çalışır |
| **Sorun yok / uyarı / hata** | Durum çubuğundaki düğme mesajları açar ve kapatır |
| **Araçlar** | Sağ üstte: dersler, hata bulma, bloklar, paylaşma, gerçek karta yükleme … Hepsi §17’de |
| **Akım · Gerilim · Isı · Ses** | Devre çalışırken tezgâhın sol altında: kablolarda akan akımı, gerilimleri, ısınan parçaları gösterir, buzzer’ı bilgisayardan duyurur |
| **Geri sar** | Canlı çalışırken son anlara döner; o andaki her değer okunur |

**Şematik ve PCB de sadedir.** Sade görünümde Şematik, Proteus’taki gibi açık renkli bir çizim sayfasıdır: solda araçlar,
sayfanın küçük resmi, **Parça Seç** düğmesi (P) ve devredeki parçalar. Altta **Çalıştır** vardır; devre şemanın üzerinde
canlı çalışır, butona şemada basılır, hatların düzeyi renkle görünür ve **Prob** ile istediğiniz noktanın gerilimi ya da
akımı sayfada yazar. Çizim sayfası alt köşedeki düğmeyle koyu renge de alınır.

![Sade görünümde çalışan şema](screenshots/urun-85-sade-sematik.png)

PCB, dört adımlık bir yol gösterir: **Parçaları diz → Yolları çiz → Denetle → 3D gör**. Her adımın düğmesi işi yapar ve biten
adım işaretlenir. 3D PCB’de **Katmanları ayır** kaydırıcısı kartı katman katman açar.

![Sade görünümde kart](screenshots/urun-86-sade-pcb.png)

![Sade görünümde simülasyon](screenshots/urun-83-sade-simulasyon.png)

Kılavuzun geri kalanı ayrıntılı görünümü anlatır; ekran görüntülerinin çoğu da ondandır.

### Ayrıntılı görünümün bölümleri

![3D tasarım çalışma alanı](screenshots/urun-02-3d-tasarim.png)

| Bölge | İşlev |
| --- | --- |
| Menü çubuğu | Dosya, Düzenle, Görünüm, Araçlar, Yardım |
| Araç çubuğu | Kaydet, Geri Al, Yinele · çalışma alanı sekmeleri · Çalıştır / Duraklat / Durdur (simülasyon) |
| Çalışma alanı sekmeleri | **3D Tasarım**, **Şematik**, **Simülasyon**, **PCB Tasarımı**, **3D PCB** (Ctrl+1…5). Hepsi aynı projenin görünümleridir ve tek bir elektriksel bağlantı modelini paylaşır |
| Sol panel | **Kütüphane** (bileşenler) ve **Proje** (bileşen, ağ ve bağlantı listesi). Ctrl+B ile açılır/kapanır |
| Sağ panel | **Özellikler**: seçili bileşenin, kablonun, ağın ya da projenin özellikleri. Ctrl+Alt+B |
| Alt panel | **Mesajlar**, **Hatalar**, **Uyarılar**, **Simülasyon Sonuçları** (geliştirme sürümünde ayrıca **Geçmiş**, bkz. §16). Ctrl+J |
| Durum çubuğu | Proje adı, kayıt durumu, etkin çalışma alanı, modül durumu (4/4), simülasyon durumu, FPS, bellek, CPU |

Çalışma alanını büyütmek için F11 (tam ekran çalışma alanı); çıkmak için Esc.

## 4. 3D Tasarım: devreyi tezgâhta kurmak

### Bileşen eklemek

Boş bir projede tezgâhın sol altında nereden başlanacağını söyleyen kısa bir not durur (önce
breadboard, sonra parçalar, sonra kablolar); ilk parçayı koyduğunuzda kaybolur.

![Boş tezgâhtaki başlangıç notu](screenshots/urun-42-bos-tezgah-ipucu.png)

Bileşen eklemenin iki yolu vardır:

1. **Sürükle-bırak.** Kütüphanedeki bileşeni tezgâha sürükleyin. Sürükleme görünümün üzerindeyken
   bileşenin saydam önizlemesi imleci izler; bıraktığınız yere yerleşir.
2. **Projeye ekle (+).** Bileşenin satırındaki + düğmesine basın, imleci tezgâha götürün ve
   tıklayın. Bu yolda bırakmadan önce **R** bileşeni döndürür, **Shift** basılıyken tıklamak aynı
   bileşenden art arda yerleştirir, **Esc** ya da sağ tık vazgeçer.

![Kütüphaneden sürüklenen direnç breadboard deliklerinin üzerinde](screenshots/urun-34-kutuphaneden-surukleme.png)

### Breadboard

Bacakları breadboard deliklerinin üzerine getirdiğinizde bileşen deliklere oturur (hedef delikler
işaretlenir) ve breadboard’un iç şeritleriyle bağlanır: orta bölümde aynı sütundaki beş delik,
kenarlarda güç rayları birbirine bağlıdır; orta oluk iki yarıyı ayırır. Üst üste yerleşim
kabul edilmez; bileşen en yakın boş konuma kayar.

**Kendiliğinden çeyrek tur.** Bıraktığınız yönde deliklere oturmayan ya da bacakları aynı şeride
düşecek (yani birbirine kısa devre olacak) bir parçayı uygulama kendiliğinden çeyrek tur döndürür:
dört bacaklı buton ve DIP entegreler orta oluğun iki yanına oturur (genişleme paketinin DIP
entegrelerinde 1 numaralı bacak sol önde kalır). Bu yalnızca yeni yerleştirilen parça için ve siz
**R**’ye basana kadar geçerlidir; R’ye bastığınızda yönü siz belirlersiniz.

Her parça breadboard’a uymaz: yüzey montaj parçalar, bacak aralığı 2,54 mm ızgaraya uymayan
parçalar (ör. genişleme paketindeki 1,27 mm aralıklı TO-92 transistörler) ve çift sıralı pin
başlıkları deliklere oturmaz. Böyle bir parçayı tezgâha serbest bırakıp bacaklarına atlama kablosu
bağlayabilirsiniz.

### Kablo çekmek

**Kablo Çiz** aracını seçin, önce bir pine ya da deliğe, sonra ikincisine tıklayın. Kablo iki
ucunun pin kimlikleriyle saklanır: bileşeni taşıdığınızda kablo onu izler; kabloların ekranda
kesişmesi elektriksel bağlantı oluşturmaz.

**Kablo rengi.** Varsayılan renk **Otomatik**tir: beslemeye giden kablo kırmızı, toprağa giden siyah,
her sinyal ayrı bir renkte çizilir; aynı hattın kabloları aynı rengi alır. Kablo Çiz aracı seçiliyken
tezgâhın üstünde bir renk paleti belirir: otomatik, siyah,
kırmızı, mavi, yeşil, sarı, turuncu, beyaz, mor, gri, kahverengi ve kendi seçeceğiniz **özel renk**.
Seçtiğiniz renk, çizeceğiniz kabloların rengidir (aynı palet kütüphanenin **Kablolar**
kategorisinin başında da durur). Çizilmiş bir kablonun rengini değiştirmek için **Seç** aracıyla
kabloya tıklayın ve paletten ya da Özellikler panelinden başka bir renk seçin. Renk yalnızca
görünüştür: kablonun bağladığı pinler ve ağlar değişmez; işlem geri alınabilir.

![Kablo rengi paleti](screenshots/urun-44-kablo-rengi.png)

Kablonun yolu kendiliğinden çizilir. Kablo, bağlandığı parçanın içinden geçmez: kontaktan
gövdenin dışına doğru çıkar, gerekirse gövdenin kenarından dolaşır. 9 V pilin kutbuna bağlanan
kablonun ucunda pilin üstüne oturan çıtçıt **pil başlığı**, güç kaynağının klemensine ya da ölçü
aletinin 4 mm yuvasına bağlanan kablonun ucunda **banana fiş** çizilir; breadboard deliğine giren
uçta atlama kablosunun siyah gövdesi durur. Kablo başka bir parçanın üstünden geçsin
istiyorsanız iki tıklama arasında boş bir yere tıklayarak rota noktası ekleyin.

![9 V pil başlığı ve kablolar](screenshots/urun-35-pil-basligi.png)

### Düzenlemek

| İşlem | Nasıl |
| --- | --- |
| Seçmek | Tıklayın; Özellikler paneli seçilen şeyi gösterir |
| Taşımak | Seçili parçayı sürükleyin (konum 2,54 mm ızgaraya oturur); ok tuşları küçük adımlarla kaydırır |
| Döndürmek | **R** (çeyrek tur, saat yönünde); **Shift+R** ters yöne. Düzenle › Saat Yönünde / Tersine Döndür |
| Çoğaltmak | **Ctrl+D** ya da Düzenle › Çoğalt. Breadboard’a takılı bir parçanın kopyası aynı kartın sıradaki boş deliklerine oturur; serbest duran parçanın kopyası yanına konur |
| Tümünü seçmek | **Ctrl+A** ya da Düzenle › Tümünü Seç |
| Silmek | Del |
| Parçayı breadboard’dan sökmek | Deliklerin dışına sürükleyin: temaslar kalkar, ağlar kendiliğinden güncellenir |
| Değer değiştirmek | Özellikler › Elektriksel Parametreler. `4,7k`, `100n`, `2M2` gibi yazımlar kabul edilir |
| Butona basmak, anahtarı çevirmek, kadranı ayarlamak | **Seç** aracıyla parçanın hareketli kısmının üzerine gelin: imleç değişir ve ne yapılacağı yazılır. Butonu basılı tutun (Shift ile bırakırsanız basılı kalır); anahtara tıklayın; potansiyometreyi ya da kadranı sağa/sola sürükleyin; kademe düğmesine tıklayın (Shift: geriye). Parçayı seçmek ya da taşımak için gövdesinden tutun, **Taşı** aracını kullanın ya da Ctrl ile tıklayın. Böyle kullanılan 35 parça vardır: çekirdek kütüphanenin buton, anahtar, potansiyometre, trimpot, kodlayıcı ve ölçü aletleri ile genişleme paketinin panel potansiyometreleri (RV16, RV24), Bourns trimpotları, toggle ve rocker anahtarları, DIP anahtarları ve B3F / B3S butonları. Diğer parçaların ayarı **Özellikler** panelinden yapılır |

![Pil taşındı, kablolar izliyor](screenshots/urun-24-3d-pil-tasindi.png)

Parçaya sağ tıkla açılan bir menü yoktur (sağ tuş görünümü döndürür); bu işlemler **Düzenle**
menüsünde ve klavye kısayollarındadır.

### Görünüm

| İşlem | Nasıl |
| --- | --- |
| Döndürmek | Sağ fare tuşuyla sürükleyin (ya da **Yörünge** aracı) |
| Kaydırmak | Orta tuşla ya da Shift + sağ tuşla sürükleyin (ya da **Kaydır** aracı) |
| Yakınlaştırmak | Fare tekerleği; araç çubuğundaki + / − |
| Hazır görünümler | İzometrik, Üst, Ön, Sağ; **Sığdır** bütün devreyi çerçeveler |
| Izgara | Izgara düğmesi |

### Şematikte olup tezgâhta eksik olan

Şemada eklediğiniz bir bileşen tezgâhın kenarına bırakılır ve yerine taşınana kadar
“yerleştirilmeyi bekliyor” olarak işaretlenir. Şemada çizdiğiniz bir bağlantı için tezgâhta kablo
**kendiliğinden çizilmez**; bağlantı “çözülmemiş” olarak listelenir. Simülasyon ve kart bu bağlantıyı
yine de kullanır. Bildirimdeki bağlantıya ya da **Hepsini atlama teliyle kur** düğmesine tıklarsanız
kablo sizin yerinize çekilir: bacak breadboard’daysa aynı şeridin boş bir deliğine, değilse pinin
kendisine takılır. Kablo takılacak boş yer yoksa hiçbir şey çizilmez ve hangi ucun dolu olduğu söylenir.

![Çözülmemiş bağlantı bildirimi](screenshots/urun-18-3d-cozulmemis-baglanti.png)

## 5. Bileşen kütüphanesi

Kütüphanede 14 kategoride **1.793 bileşen** vardır: uygulamanın çekirdek kütüphanesi (103 bileşen)
ve “NOTREDA Component 0.1.0” genişleme paketi (1.690 bileşen). İkisi aynı panelde, aynı
kategorilerde listelenir.

| Ne | Nasıl |
| --- | --- |
| Gezinmek | Kategoriye tıklayın. Genişleme paketinin parçaları kategorinin içinde **alt gruplar** hâlinde durur (ör. Entegre Devreler › İşlemsel Yükselteçler); gruba tıklayınca parçaları açılır. Çekirdek kütüphanenin parçaları kategorinin başında, grupsuz listelenir |
| Uzun listeler | Bir kerede 60 satır gösterilir; listenin sonundaki **Daha fazla göster** kalanları getirir |
| Aramak | Arama kutusu ada, parça numarasına (`lm358`, `74hc00`), grup adına (`işlemsel yükselteç`) ve etiketlere bakar; birden çok sözcük yazarsanız hepsi aranır. Türkçe harf ve büyük/küçük harf fark etmez: `direnc`, `kondansator`, `role` aradığınızı bulur. Sonuçlar ilgiye göre sıralanır: `direnç` yazınca önce eksenel direnç, `555` yazınca önce NE555 gelir. Arama sırasında eşleşen parçalar kategorilerine göre, gruplara ayrılmadan listelenir |
| Süzmek | Tümü / 3D / SİM / ŞEMA / PCB düğmeleri yalnızca o alanda kullanılabilen bileşenleri bırakır (SİM: 1.288, PCB: 1.745 bileşen). Yıldız yalnızca favorileri gösterir |
| Kılıf | Aynı parçanın farklı kılıfları ayrı satırlardır; satırdaki küçük etiket kılıfı söyler (DIP-8, SOIC-8…) |

![Genişleme paketinin grupları](screenshots/urun-15-genisleme-gruplari.png)

Her bileşenin dört **yetenek göstergesi** vardır:

| Gösterge | Anlamı | Çekirdek kütüphane (103) | Genişleme paketi (1.690) |
| --- | --- | --- | --- |
| 3D | 3D modeli var | 103 | 1.690 (model üst verisiyle tutarlı; ölçüleri üretici belgesiyle doğrulanmamış) |
| SİM | Simülasyonda hesaplanır | 95 bileşenin modeli var; 8’i yalnızca iletken (breadboard, kablolar) | 1.577 parça türünün modeliyle simüle edilir (gösterge turuncu: parçanın değerleri doğrulanmamış); 113’ü yalnızca iletken (bağlantı elemanları) |
| ŞEMA | Şemada çizilir | 82 bağlı sembol + 14 blok sembol | 536 genel sembol + 1.142 blok sembol; bacak işlevleri doğrulanmamış |
| PCB | Ayak izi var | 67 bileşen: 48’i doğrulanmış desenle tam eşleşir, 17’si uyumlu bir desen kullanır, 2’sinin deseni doğrulanmamıştır. 29 parçanın ayak izi yoktur (§10) | 1.678 parça: 909 yerleşik ayak izi, 769 modelden üretilmiş (doğrulanmamış) lehim deseni |

Soluk bir gösterge “yok”, turuncu bir gösterge “var ama doğrulanmamış” demektir; ayrıntı kartı bunu
sözle yazar. Genişleme paketinin parçalarında ŞEMA ve PCB göstergeleri turuncudur (yalnızca 3D’de
kullanılabilen 12 yardımcı parçada soluktur).

> **Genişleme paketinin teknik verileri doğrulanmamıştır.** Bu 1.690 bileşenin bacak adları, anma
> değerleri ve ölçüleri üretici belgeleriyle tek tek karşılaştırılmamıştır (paketin kendi beyanı).
> Uygulama bunu her parçanın ayrıntı kartında söyler; 3D göstergesi yeşildir, çünkü model kendi üst
> verisiyle tutarlıdır, ancak açıklaması ölçülerin üretici belgesiyle doğrulanmadığını belirtir.
> Gerçek bir devrede ya da kart siparişinde kullanmadan önce parçanın veri sayfasına bakın.
>
> **Aile modeli ne demek?** Paketin bir parçası (ör. BC547, IRFZ44N, TL072, 74HC161) kendi türünün
> genel modeliyle simüle edilir; modele verilen kazanç, iletim direnci, çıkış gerilimi gibi değerler
> paketin verdiği tipik değerlerdir. Devre mantığını ve mertebeleri görmek için uygundur; belirli
> bir parçanın veri sayfasındaki eğrileri vermez. Ayrıntı kartındaki SİM açıklaması bunu yazar.

![Ayrıntı kartı ve 3D önizleme](screenshots/urun-13-kutuphane-ayrinti.png)

Bileşenin adına tıklayınca **ayrıntı kartı** açılır: bileşenin 3D modeli (sürükleyerek
döndürün, tekerlekle yakınlaştırın, çift tıklayarak ilk görünüme dönün), açıklaması, pin sayısı,
dört yeteneğin sözle açıklaması ve ayarlanabilir parametreleri. Sembolü ya da ayak izi parçanın
kendisine ait değilse kart farkı da yazar (ör. fotodirençte “uyumlu ayak izi (tam eşleşme değil)”
ve altında “Bacaklar 2,54 mm aralığa bükülerek takılır.”). Genişleme paketinin parçalarında
kart ayrıca **Teknik değerler** bölümünü (besleme gerilimi, anma akımı gibi düzenlenemeyen
değerler) ve doğrulanmamış veri bildirimini gösterir.

![Genişleme parçasının ayrıntı kartı](screenshots/urun-16-genisleme-ayrinti.png)

Yalnızca 3D’de kullanılabilen 12 yardımcı parça vardır (soğutucular, delikli plaketler, kısa devre
köprüsü, kollu klemensler, lehim istasyonu): şemada ve kartta yer almazlar.

## 6. Simülasyon

**Simülasyon** sekmesi tezgâhı üstte, çalıştırma düğmelerini ve sekmeleri altta gösterir. Geniş ekranda
çalıştırma çubuğunun sağındaki **yerleşim düğmesi** paneli tezgâhın yanına alır.

![DC çalışma noktası: LED yanıyor](screenshots/urun-03-simulasyon-led-yaniyor.png)

İkisinin arasındaki çizgi bir **ayırıcıdır**: sürükleyerek 3D görünümü ya da sonuçları
büyütebilirsiniz; çift tıklama varsayılan bölünmeye döner. Sığmayan sekmeler (Osiloskop, Fonksiyon
Üreteci, Güç Kaynağı…) için sekme şeridinin iki yanında **oklar** belirir; fare tekerleği de şeridi
kaydırır.

![Simülasyon tezgâhı](screenshots/urun-40-simulasyon-tezgahi.png)

1. **Analiz türü**nü seçin.
2. Gerekli değerleri girin.
3. **Çalıştır**’a basın. Hesap ayrı bir iş parçacığında yapılır; arayüz kilitlenmez ve **Durdur** ile kesilebilir.

| Analiz | Ne hesaplar | Ayarlar |
| --- | --- | --- |
| DC çalışma noktası | Kararlı durumdaki gerilim ve akımlar | — |
| Geçici durum (zaman) | Gerilim ve akımların zamana göre değişimi | Süre, zaman adımı, başlangıç (çalışma noktasından / sıfır durumdan) |
| AC frekans taraması | Girişten çıkışa kazanç ve faz, −3 dB frekansı | Başlangıç ve bitiş frekansı, dekat başına nokta, giriş kaynağı (fonksiyon üreteci ya da devredeki bir pil), çıkış düğümü |
| DC tarama | Bir kaynağın gerilimi adım adım değişirken devre | Taranan kaynak, başlangıç, bitiş, adım |
| Canlı (etkileşimli) | Devre gerçek zamanda sürekli çalışır | Zaman adımı, hız çarpanı |

**Sonuçlar** sekmesi ağ gerilimlerini ve her bileşenin akımını, gücünü ve durumunu (LED için
“Yanıyor · Parlak”, buton için “Kapalı”) listeler; altında tanılama iletileri yer alır.
**Grafik** sekmesi zaman, frekans ya da tarama eğrilerini çizer; hangi sinyallerin çizileceğini
üstteki düğmelerden seçersiniz.

![DC taraması](screenshots/urun-31-dc-taramasi.png)

![AC taraması: kazanç ve faz](screenshots/urun-27-ac-taramasi.png)

**Kontroller** sekmesinde devredeki her buton, anahtar, potansiyometre ve algılayıcının bir kartı vardır:
sıcaklık, uzaklık, ışık gibi ortam değerleri sürgüyle ya da yazılarak verilir. Canlı analiz çalışırken
değişiklikler anında uygulanır: butona basarsınız, LED yanar. **Basılı tut** düğmesi yalnızca basarken etkindir.
Yedi parçadan sonra bir arama kutusu çıkar.

**Ekranlar** sekmesi çalışan devrede bir şey gösteren her parçayı büyük çizer: OLED ve TFT ekranlar, LCD,
yedi parçalı göstergeler, LED şerit, halka ve matrisler. Altında ışıklar, motorlar, röleler ve sesler
durumlarıyla sıralanır (servo açısı, motor hızı, buzzer frekansı). Aynı ekranlar 3D görünümün sağ altında küçük
olarak ve parçanın kendi modelinin üzerinde de ışır; karta tıklayınca parça 3D’de seçilir.

![Akıllı istasyon çalışırken: Ekranlar sekmesi](screenshots/urun-71-akilli-istasyon.png)

![Canlı simülasyon: butona basıldı](screenshots/urun-32-canli-buton-basili.png)

**3D görünümde sonuçlar.** LED’ler hesaplanan akımla yanar (parlaklık = akım / 20 mA); genişleme
paketinin LED’leri de böyledir. Çekirdek kütüphanenin DC motoru, servosu ve adım motoru hesaplanan
hız ve açıyla döner; genişleme paketinin motorları ve servoları simüle edilir ama modelleri dönmez
(durumları Ekranlar ve Sonuçlar sekmelerinde görünür). İki anahtar
ağ gerilimlerini ve pin akımlarını tezgâhın üzerinde etiket olarak gösterir; etiketler birbirini
örtmez, yakınlaştıkça daha fazlası görünür.

![3D görünümde ölçüm etiketleri](screenshots/urun-33-3d-olcum-etiketleri.png)

**Sonuç güncel mi?** Devreyi ya da bir değeri değiştirdiğinizde eski sonuç “güncel değil” olarak
işaretlenir ve 3D görünümden kaldırılır; yeniden çalıştırmanız gerekir.

**Tanılama iletileri.** Uygulama şu durumları Türkçe olarak bildirir: bağlanmamış bacak, boşta
düğüm, kısa devre, toprak bulunamadı (bilgi notu: gerilimler hangi düğüme göre verildi),
programdaki yanlış ya da çalışırken durduran hata, bir bileşenin akım sınırının aşılması,
yakınsama sorunu, girişi olmayan AC taraması ya da kaynağı seçilmemiş DC taraması. Bir çalışma
başarısız olursa nedeni tezgâhın içinde, sonuçların üstündeki kırmızı şeritte de yazar.

Uyarı **verilmeyen** olağan durumlar: reosta olarak bağlanan potansiyometrenin boş ucu,
değiştirmeli (SPDT) anahtarın kullanılmayan kontağı, multimetrenin kullanılmayan girişi ve
osiloskobun boş kanalı. Toprakla bağı olmayan ama kendi kaynağı olan bir bölüm (optokuplörün pille
beslenen giriş tarafı, ayrı kaynaklı röle kontak devresi) “yalıtılmış devre” bilgi notuyla
bildirilir ve kendi kaynağının eksi ucuna göre çözülür.

**Genişleme paketinin parçaları** türlerinin modeliyle simüle edilir; değerleri paketin doğrulanmamış
verisidir (§5). Boş bırakılan bir besleme ya da giriş ucu çalıştırmayı durdurmaz: hangi ucun boşta olduğu
bir notla söylenir.

![Başarısız çalışmanın nedeni](screenshots/urun-41-simulasyon-basarisiz.png)

Sıcaklık: yeni projeler 27 °C ortam sıcaklığıyla çözülür.

## 7. Ölçü aletleri

### Tezgâha konan aletler

Kütüphanenin **Ölçüm Cihazları** kategorisindeki dört alet tezgâha bir bileşen gibi konur ve
atlama kablolarıyla devreye bağlanır: **Dijital Multimetre**, **Osiloskop**, **Fonksiyon Üreteci**
ve **Ayarlı Güç Kaynağı**. Simülasyon çalışırken her aletin kendi ekranı ölçtüğü değeri gösterir.

![Multimetre pil gerilimini gösteriyor](screenshots/urun-45-multimetre-pil-gerilimi.png)

| Alet | Bağlantı | Model üzerindeki kontroller |
| --- | --- | --- |
| **Multimetre** | Gerilim, direnç, süreklilik, diyot ve frekans için **VΩ** ve **COM**; akım için **A** ve **COM** (alet devreye seri girer) | Seçici düğme: Kapalı, V⎓, V~, A⎓, A~, Ω, süreklilik, diyot, Hz |
| **Osiloskop** | **CH1**, **CH2** ve ortak **GND** | Zaman tabanı, iki düşey ölçek, tetik seviyesi, çalıştır/durdur |
| **Fonksiyon Üreteci** | **OUT** ve **GND** | Dalga biçimi, frekans kadranı ve kademesi, genlik, ofset, çıkış |
| **Güç Kaynağı** | **+**, **−** (ve toprak) | Gerilim, akım sınırı, çıkış düğmesi |

- Simülasyon çalışmıyorsa multimetre sayı yerine “----” ve “SİMÜLASYON KAPALI” yazar; seçici
  **Kapalı** konumundayken ekran karanlıktır. Hiçbir zaman uydurma bir değer gösterilmez.
- Alet yanlış bağlanırsa ekranında kısa bir uyarı (“PROBLAR BAĞLI DEĞİL”, “PROB A GİRİŞİNDE”,
  “A GİRİŞİ BOŞ”, “DEVREDE GERİLİM VAR”), Mesajlar panelinde de açıklaması çıkar. Kırmızı prob
  **A** girişindeyken gerilim ölçmeye çalışmak gerçek alette olduğu gibi devreyi kısa devre eder.
- AC gerilim, AC akım ve frekans yalnızca zaman analizinde ya da canlı simülasyonda ölçülür; DC
  çalışma noktasında 0 okunur. Osiloskop izi de canlı simülasyonda oluşur.

### Simülasyon çalışma alanındaki sanal aletler

Bu aletler Simülasyon çalışma alanının sekmeleridir; tezgâha konmadan, pin seçilerek bağlanırlar. **Problar**, bileşen ve pin seçilerek
bağlanır; nişangâh düğmesi (“Seçimden al”) 3D görünümde seçili bileşenin pinini alır. Alet
ayarları ve prob bağlantıları projeyle birlikte kaydedilir.

| Alet | Ne yapar |
| --- | --- |
| **Multimetre** | DC/AC gerilim, DC/AC akım, direnç, süreklilik, diyot testi. Giriş direnci 10 MΩ, akım şöntü 0,1 Ω’dur ve devreye dahil edilerek hesaplanır. Akım ölçümünde alet seçtiğiniz pinin arasına girer |
| **Osiloskop** | 4 kanal. Geçici durum ya da canlı analizle çalışır; tepe-tepe, ortalama, RMS ve frekans ölçer; tetikleme (seviye, kenar) |
| **Fonksiyon Üreteci** | Sinüs, kare, üçgen, darbe, DC; frekans, genlik, ofset. Çıkış empedansı 50 Ω. Yalnızca çıkışı açıkken ve iki ucu da bağlıyken devreye eklenir |
| **Güç Kaynağı** | Ayarlı DC kaynak: gerilim ve akım sınırı (sınıra ulaşınca sabit akım kipine geçer); ölçülen çıkışı gösterir |
| **Lojik Analizör** | 16 kanala kadar sayısal iz; kenar sayısı, frekans, yüksekte kalma oranı. Yalnızca üzerinde sayısal bir uç (lojik entegre ya da mikrodenetleyici pini) bulunan ağlar kaydedilir |

![Multimetre](screenshots/urun-04-simulasyon-multimetre.png)

![Fonksiyon üreteci ve osiloskop](screenshots/urun-28-fonksiyon-ureteci-osiloskop.png)

Bütün okumalar simüle edilen devre durumundan hesaplanır; hiçbir değer üretilmez ya da tahmin edilmez.

## 8. Arduino programı çalıştırmak

Kütüphanedeki bütün kartlar ve mikrodenetleyiciler programla çalışır: Arduino Uno, Nano, Mega, Leonardo, Micro, ESP32,
ESP8266, STM32, Raspberry Pi Pico, ATtiny, PIC, 8051 … ESP32, ESP8266, Pico ve Pico W’de program **MicroPython** ile de yazılabilir;
kod yazmak istemeyenler için **Bloklarla kodlama** vardır (§17).

![Kod sekmesi, seri monitör ve çalışan ekranlar](screenshots/urun-72-kod-sekmesi.png)

1. Kartı tezgâha yerleştirip devreyi kurun.
2. Simülasyon › **Kod** sekmesinde programa nasıl başlayacağınızı seçin:
   - **Devreme göre kod oluştur**: karta bağladığınız parçaları okuyup çalışan bir ilk program yazar,
   - **Örnekler**: kartın bacaklarına göre hazırlanmış kısa programlar,
   - **Boş kod**, ya da **Dosyadan aç** ile bilgisayarınızdaki bir `.ino` dosyası.
3. **Yükle ve çalıştır**’a basın. Yanlış varsa satırıyla ve Türkçe açıklamasıyla editörün altında yazar; satıra tıklayınca
   imleç oraya gider.
4. Program çalışırken **Seri Port**, **Bacaklar** ve **Kontroller** ile izleyin ve değiştirin. Programı değiştirdiyseniz
   **Karta yükle** onu yeniden başlatır.

Dil Arduino C++’tır: sınıflar, `String`, diziler, işaretçiler, kesmeler, `millis()`, `tone()`, `analogWrite()` … Yaygın
kitaplıklar hazırdır; `#include <` yazınca listelenir. Olmayan bir kitaplık için aynı işi gören varsa adı söylenir. ESP32,
ESP8266 ve Pico W’nin WiFi’si uygulamanın içindeki **sanal ağda** çalışır (§17); Bluetooth benzetilmez.

**Hata ayıklama.** Editörde satır numarasına tıklayın: program o satırda durur. **Hata ayıkla** sekmesinde *Devam et*,
*Sonraki satır*, *Adım at* (işlevin içine girer) ve *İşlevden çık* düğmeleri, değişkenlerin o anki değerleri ve istediğiniz
kadarının (en çok altı) zaman içindeki eğrisi vardır. Duran yalnızca işlemcidir; devre çalışmayı sürdürür.

**Seri çizici.** Program `Serial.print` ile sayı yazıyorsa Seri Port sekmesindeki eğri düğmesi değerleri canlı çizer. Kurallar
Arduino IDE’deki gibidir: satır başına bir nokta, değerler arasında virgül ya da boşluk, ad vermek için `sicaklik:21.5`.

![Seri değerlerin canlı eğrisi](screenshots/urun-89-seri-cizici.png)

**Protokol çözücü.** Lojik analizörün altındadır: kaydedilen I²C, SPI ve UART hatlarını okunur metne çevirir: hangi
adrese ne yazıldığı ve ne okunduğu.

**Bellek göstergesi.** Editörün altındaki iki çubuk, programın ve değişkenlerin gerçek kartta kaplayacağı yeri **tahmin eder**. Sınırların tamamı: [KNOWN_LIMITATIONS.md §3](../KNOWN_LIMITATIONS.md#3-simülasyon).

**Derlenmiş program (HEX).** Uno ve Nano, Arduino IDE’nin ürettiği Intel HEX dosyasını da çalıştırır; bunlarda gerçek
ATmega328P işlemcisi komut komut benzetilir. **Kod › Derlenmiş yazılım (HEX)** bölümünden bir örnek seçin ya da dosyanızı
yükleyin. Kartta HEX varken yazdığınız program çalışmaz; HEX’i kaldırınca yeniden o kullanılır.

Hazır örnek programlar (14; üçü seri port içindir): yanıp sönen LED (D13, yaklaşık 1 Hz), hızlı kare dalga (D13, yaklaşık
1 kHz), buton ile LED (D4 girişi, D13 çıkışı), PWM çıkışı (D6, %25 görev oranı), analog eşik
(A0 > 2,5 V ise D13 yanar), ADC → PWM (A0’daki gerilim D6’nın görev oranını belirler), 4 bit ikili
sayıcı (D8…D11), yürüyen ışık (D2…D7), trafik ışığı (D8, D9, D10), 440 Hz ton (D6) ve butonla servo
(D9’da 20 ms periyotlu servo işareti). Her birinin kaynak kodu (AVR çevirici dili)
`examples/firmware` klasöründedir ve her biri Devre Kütüphanesi’nin **Arduino Uygulamaları**
konusundaki bir devrede kullanılır.

![Arduino: osiloskopta D13](screenshots/urun-16-osiloskop-arduino.png)

**Sıfırlama düğmesi.** Kartın üzerindeki sıfırlama düğmesine 3D modelde **Seç**
aracıyla basabilirsiniz: basılı tuttuğunuz sürece işlemci sıfırlamada kalır (bacakları giriş olur,
D13’teki LED söner), bıraktığınızda program ilk komutundan yeniden başlar. Canlı simülasyon bu
sırada çalışmaya devam eder. Shift ile bırakırsanız düğme basılı kalır; yeniden tıklayınca kalkar.

![Arduino’nun sıfırlama düğmesi basılı: LED sönük](screenshots/urun-47-arduino-sifirlama-dugmesi.png)

Canlı simülasyonun hızı bilgisayara bağlıdır; devre zamanı gerçek zamanın gerisinde kalabilir.
Arayüz geçen devre zamanını gösterir.

## 9. Şematik

**Şematik** sekmesi tezgâhta kurduğunuz devrenin şemasını kendiliğinden çizer: aynı bileşenler,
aynı pinler, aynı ağlar. Breadboard ve atlama kabloları şemada yer almaz; kurdukları bağlantılar
ağlarda görünür.

![Şematik](screenshots/urun-05-sematik.png)

Otomatik çizim kaynağı sola, yükü sağa koyar; paralel kolları alt alta dizer, aynı ağın dallarını
bağlantı noktasıyla birleştirir ve hatları sembollerin üstünden geçirmez. Sayfa açıldığında çizim
pencereye sığdırılır. Bu bir yerleşim yardımcısıdır: yoğun devrelerde hatlar kesişebilir, sembolleri
sürükleyerek düzeltebilirsiniz. Çizim, siz şemayı düzenleyene kadar projeye yazılmaz.

![Boş projeden kurulan devrenin kendiliğinden çizilen şeması](screenshots/urun-37-sifirdan-sematik.png)

| İşlem | Nasıl |
| --- | --- |
| Bileşen eklemek | Soldaki “Bileşen Ekle” listesinden seçip sayfaya tıklayın (R döndürür, X aynalar). Bileşen projeye eklenir ve tezgâhta yerleştirilmeyi bekler. Liste kütüphanenin şemada çizilebilen 1.774 parçasını sunar ve bir kerede 200 satır gösterir; aradığınızı arama kutusu ya da kategori seçimiyle bulun |
| Bağlantı çizmek | “Bağlantı Oluştur” aracı: başlamak için tıklayın, köşeler için tıklayın, bir pinde ya da bağlantıda bitirin |
| Ağ etiketi | Aynı adı taşıyan etiketler aynı ağdır; etiket, ağın adını da belirler. Başka bir ağın taşıdığı ad verilemez (uygulama nedenini söyler); iki ağı birleştirmek için hatla bağlayın |
| Toprak ve güç simgeleri | Toprak simgesi bağlanan ağı simülasyonun referans düğümü yapar |
| Değer ve referans | Sağdaki “Bileşen” bölümünde. Değer, tezgâhtaki parametreyle aynı şeydir (`4k7` yazılabilir) |
| Ayak izi | Aynı bölümde seçilir; “PCB’ye dahil etme” parçayı kartın dışında tutar |
| Elektriksel kural kontrolü | Sağda; bulgular tıklanınca ilgili yere gidilir |
| Netlist | Sağ altta; JSON olarak gösterilir ve kaydedilir |

Tezgâhta fiziksel olarak kurulu bir bağlantı (bir kablo ya da breadboard şeridi) şemadan
kaldırılamaz; uygulama nedenini söyler. Önce 3D çalışma alanında kabloyu sökün.

**Semboller.** Çizilmiş sembolü olmayan parçalar (çekirdek kütüphanede 21, genişleme paketinde
1.142 parça) pin listesinden üretilen dikdörtgen bir **blok sembolle** çizilir: her bacak, numarası
ve adıyla bloğun kenarındadır. Genişleme paketinin parçalarında bloğun yerleşimi kılıfın üstten
görünüşü gibidir (ilk yarı sol kenarda yukarıdan aşağı, ikinci yarı sağ kenarda aşağıdan yukarı)
ve pin numaraları parçanın kendi numaralarıdır.

![Genişleme paketinin parçaları şemada](screenshots/urun-19-genisleme-sematik.png)

## 10. PCB Tasarımı

Tezgâhta kurduğunuz devre birkaç tıklamayla karta gider. PCB Tasarımı sekmesini açtığınızda
üstteki bildirim şeridi sıradaki adımı ve düğmesini gösterir:

![Kart dışında bekleyen ayak izleri ve “Otomatik Yerleştir”](screenshots/urun-38-otomatik-yerlesim.png)

1. **Önerileni Ata.** Kendi ayak izi olmayan parçalar için uygulama bir öneri gösterir
   (“BT1 → Klemens 2'li (5,08 mm)”). Karta lehimlenmeyen bir parça (pil, güç kaynağı, motor)
   karta bir bağlantı elemanıyla bağlanır: kaynak ve motorlar için vidalı klemens, diğerleri için
   pin başlığı. Düğme önerilenleri atar. Başka bir seçim için sağ paneldeki **Şemadan Güncelle**
   bölümünü kullanın: orada önerilen atanır, pin sayısı uyan başka bir bağlantı elemanı seçilir ya
   da parça **kartın dışında bırakılır**.
2. **Karta Aktar.** Devredeki parçaların ayak izlerini kart sınırının altına bırakır.
   Breadboard’lar ve atlama kabloları **aktarılmaz**.
3. **Otomatik Yerleştir.** Kartın dışında bekleyen ayak izlerini bağlantılarına göre karta dizer
   (1,27 mm ızgara, parçalar arasında 2,54 mm). Kart dikdörtgense ve parçalar sığmıyorsa kart
   büyütülür. Karttaki parçalara, kilitli ya da yolu bağlı ayak izlerine dokunmaz. Aynı düğme araç
   çubuğundadır ve seçili ayak izlerini yeniden dizer. İsterseniz parçaları kendiniz sürükleyin:
   **R** döndürür, **F** diğer yüze alır.
4. **Kartı Sığdır.** Yeni proje 50 × 40 mm kartla başlar. Yerleşimden sonra kart parçalardan
   belirgin biçimde büyükse şerit bunu söyler (“Kart 50 × 40 mm; üzerindeki parçalar için 34 × 32 mm
   yeterli”): **Kartı Sığdır** kartı parçalara göre ayarlar, **Böyle Kalsın** öneriyi kapatır. Aynı
   düğme araç çubuğunda her zaman durur. Kart boyutunu kendiniz de yazabilirsiniz: hiçbir şey seçili
   değilken sağ paneldeki **Kart** bölümünde genişlik ve yükseklik.
5. **Otomatik Yönlendirme.** Bütün bağlantıları yönlendirmeyi dener (iptal edilebilir; her kartı
   tamamlaması garanti değildir, kalanlar “Bağlantısız Hatlar” rozetinde sayılır). Elle çizmek için
   “Bakır Yol Çiz”: **V** geçiş deliği ekleyip katman değiştirir.
6. **Tasarım Kuralı Kontrolü.** Açıklık, yol genişliği, delik, kart kenarı ve bağlanmamış hat
   denetimleri. **Tasarım Kontrolü** sekmesi elektriksel ve tasarım kurallarını birlikte listeler.
7. **Üretim Dosyaları** (§11).

![Kartı Sığdır](screenshots/urun-53-kart-sigdir.png)

**Kartı Sığdır** kartı, üzerindeki ayak izlerini (yerleşim alanlarıyla), bakırı (kenar kuralıyla),
delikleri ve serigrafiyi içine alan en küçük tam milimetrelik dikdörtgene ayarlar. Hiçbir şeyi
taşımaz, tek geri alma adımıdır (Ctrl+Z). Yalnızca dikdörtgen kartta çalışır; kartın dışında
bekleyen ayak izlerini saymaz ve bunu söyler. Kartta bakır bölge varsa küçültmeden sonra
**Bölgeleri Doldur** ile dolguyu yenileyin.

**Otomatik yönlendirme hangi yüze çizer?** İki katmanlı kartta yollar, delikli parçalar arasında
üst yüzde toplanır; kartta yüzey montaj parça varsa delikli parçalar arası bağlantılar alt yüze
konur ve üst yüz yüzey montaj pedlere kalır. Geçiş deliği (via) pahalı sayılır: yalnızca yol
aynı yüzde bulunamadığında ya da uzun bir dolaşmayı önlediğinde kullanılır. Tek yüzlü kart için sağ
panelde **Kart › Bakır katman yapısı**nı “Tek katman” yapın.

![Boş projeden kurulan devrenin yönlendirilmiş kartı](screenshots/urun-39-sifirdan-kart.png)

Yerleşim ve yönlendirme birer geri alma adımıdır (Ctrl+Z). Otomatik yerleşim bir yardımcıdır:
klemensin kart kenarına bakması, ısınan parçaların ayrılması gibi tasarım kararları size kalır.
Arduino Uno kalkanında parçalar kalkanın dış hattının yanına konur.

**Hangi parçanın ayak izi var?** Çekirdek kütüphanenin 96 parçasının 67’si kendi ya da uyumlu bir
ayak iziyle gelir. Potansiyometre, trimpot, röle, döner kodlayıcı, köprü doğrultucu, bobinler ve
Uno, Nano, ESP32 dışındaki geliştirme kartları ve tezgâh ölçü aletleri gibi 29 parçanın ayak izi yoktur; bunlar için
bağlantı elemanı önerilir (parçanın kendi kılıfı değildir: kartta gövdesi için yer ayrılmaz).
Genişleme paketinin parçaları ayak izleriyle gelir: kılıfı uygulamanın yerleşik ayak izlerinden
birine uyanlar onu kullanır, diğerleri parçanın 3D modelinden üretilmiş bir **lehim deseni** alır
(doğrulanmamıştır; üretim raporu bunu söyler). Karta lehimlenmeyen parçalar (pil, motor, fan, ölçü
aleti…) kartta her ucu için bir kablo pedi olan bir sıra olarak yer alır.

![Yönlendirilmiş kart](screenshots/urun-07-pcb-yonlendirilmis.png)

Diğer araçlar: kart sınırı (dikdörtgen, çokgen), kart boşluğu, montaj deliği, bakır bölge / toprak
düzlemi, serigrafi metni, ölçüm, hizalama; katman görünürlüğü sağdaki listeden yönetilir. Kart
bir, iki ya da dört bakır katmanlı olabilir (dört katman deneyseldir).

**Devre sonradan değişirse** kartınız silinmez: “Şemadan Güncelle” uygulanacak değişiklikleri
listeler; var olan yerleşimi ya da bakırı silecek olanlar ayrıca onayınızı ister.

## 11. 3D PCB ve üretim dosyaları

**3D PCB** sekmesi kartı üç boyutlu gösterir. Bir bileşen, modelinin pinleri ayak izinin pedlerinin
üzerine oturtulabiliyorsa kütüphanedeki modeliyle çizilir; oturtulamıyorsa (ör. Arduino Uno) ya da
parça karta lehimlenmiyorsa modelin yerine ayak izinin sade gövdesi görünür. Bağlantı elemanları
(vidalı klemens, pin başlığı) kendi biçimleriyle çizilir: pilin yerinde pil değil, kablosunun
bağlandığı klemens durur.

![3D PCB](screenshots/urun-09-pcb-3d.png)

PCB Tasarımı › **Üretim Dosyaları** sekmesi şu dosyaları üretir ve tek bir ZIP paketinde toplar:

| Dosya | Biçim |
| --- | --- |
| Bakır, lehim maskesi, serigrafi, kart kenarı katmanları | Gerber X2 (RS-274X uyumlu) |
| Delikler | Excellon / XNC |
| Malzeme listesi | CSV |
| Dizgi (pick-and-place) dosyası | CSV |
| Dışa aktarma raporu | JSON ve metin |

![Üretim dosyaları ve rapor](screenshots/urun-10-uretim-dosyalari.png)

**Raporu okuyun.** Rapor kart boyutunu, delik ve bileşen sayılarını, kural denetiminin sonucunu
ve **üretimi engelleyen durumları** yazar. Doğrulanmamış bir ayak izi kullanıldığında (ör. 12 mm
buzzer ya da genişleme paketinin üretilmiş lehim desenlerinden biri) durum “Engellendi” olur; rapor
hangi parçanın hangi deseni kullandığını yazar ve dosyalar yine de üretilir. Engel yoksa durum
“İncelenmedi”dir: uygulama bir kartı kendiliğinden “üretime hazır” diye işaretlemez; raporu ve
dosyaları incelediğinizi siz işaretlersiniz. Dosyalar yapısal olarak
denetlenmiştir, ancak bir üretici tarafından doğrulanmamıştır: sipariş vermeden önce bağımsız bir
Gerber görüntüleyicide inceleyin ve üreticinizin kurallarıyla karşılaştırın.

## 12. Dışa ve içe aktarma

**Dosya › Dışa Aktar**:

| Biçim | İçerik |
| --- | --- |
| Proje verisi (JSON) | Projenin tamamı |
| Bağlantı listesi (JSON) | Bileşenler ve ağlar |
| Malzeme listesi (CSV) | Devredeki bileşenler |
| PCB üretim paketi | Yukarıdaki ZIP |
| PCB malzeme listesi (BOM), PCB yerleşim dosyası | Karttaki bileşenler |
| KiCad projesi (.zip) | Şema ve kart, KiCad 7 ve sonrasının açtığı bir proje olarak |
| SPICE netlist (.cir) | Devrenin simülasyon motorunda çözülen hâli: elemanlar, `.model` kartları ve seçili analiz. SPICE karşılığı olmayan parçalar (işlemsel yükselteç makrosu, NE555, lojik entegreler, mikrodenetleyici kartları) yazılmaz ve adlarıyla bildirilir |

**Dosya › İçe Aktar** bir proje verisini (JSON ya da `.arclabs`) yeni bir kopya olarak açar.
**SPICE netlist (.cir)** de seçilebilir: tanınan elemanlar parça olarak tezgâha kurulur, tanınmayanlar satırıyla bildirilir.

## 13. Ayarlar

Dosya › Ayarlar (Ctrl+,):

| Bölüm | Ayarlar |
| --- | --- |
| Genel | Arayüz dili (Türkçe / English) |
| Proje ve Kayıt | Otomatik kaydetme ve aralığı, kayıtlı dosyanın da güncellenmesi, kaydederken `.bak` yedeği, geri alma adımı sınırı |
| Görünüm | Çalışma alanında ızgara, durum çubuğunda performans ölçümleri (FPS, bellek, CPU) |
| Performans | **Görüntü kalitesi** (Düşük / Orta / Yüksek), donanım hızlandırma (yeniden başlatma gerektirir), 3D görünüm için GPU tercihi |
| Gizlilik | Uygulama verilerinin klasörü; internete ne zaman ve ne için bağlanıldığı |

Görüntü kalitesi yalnızca 3D görünümlerin gölge, kenar yumuşatma ve çözünürlük düzeyini
değiştirir; proje verisini ve simülasyon sonuçlarını etkilemez. Yavaş bir bilgisayarda “Düşük”
seçin.

Araçlar menüsü: **Projeyi Doğrula** (şema, bütünlük ve kural denetimleri; sonuçlar alt panelde),
**Modül Yöneticisi** (dört modülün sürümü ve durumu), **Günlük Klasörünü Aç**.

## 14. Klavye ve fare

| Kısayol | İşlev |
| --- | --- |
| Ctrl+N, Ctrl+O | Yeni proje, proje aç |
| Ctrl+L | Devre Kütüphanesi |
| Ctrl+S, Ctrl+Shift+S | Kaydet, farklı kaydet |
| Ctrl+Z, Ctrl+Y | Geri al, yinele |
| Del | Seçimi sil |
| Esc | Seçimi temizle, süren işlemi iptal et, tam ekrandan çık |
| Ctrl+1 … Ctrl+5 | 3D Tasarım, Şematik, Simülasyon, PCB Tasarımı, 3D PCB |
| Ctrl+B, Ctrl+Alt+B, Ctrl+J | Bileşen, özellikler ve tanılama panellerini aç/kapat |
| F11 | Tam ekran çalışma alanı |
| F1 | Yardım |
| Ctrl+, | Ayarlar |
| Ctrl+K (ya da Ctrl+Shift+P) | Komut paleti (geliştirme sürümü, §16) |
| Ctrl+F | Sol paneldeki arama ya da süzgeç alanı (geliştirme sürümü) |
| Alt+←, Alt+→ | Seçimler arasında geri, ileri (geliştirme sürümü) |
| Shift+F10 | Proje gezgininde odaktaki satırın sağ tık menüsü (geliştirme sürümü) |

Aynı liste uygulamada Yardım › Klavye Kısayolları penceresindedir (Genel, 3D tezgâh, Şematik, PCB).

![Klavye Kısayolları penceresi](screenshots/urun-43-klavye-kisayollari.png)

| 3D tezgâh | İşlev |
| --- | --- |
| S, T, D, K | Araçlar: Seç, Taşı, Döndür, Kablo Çiz |
| R, Shift+R | Seçili parçayı ya da yerleştirilmekte olan bileşeni döndür (saat yönünde, ters yönde) |
| Ctrl+D | Çoğalt (takılı parçanın kopyası sıradaki boş deliklere oturur) |
| Ctrl+A | Tümünü seç |
| Ok tuşları | Seçili parçayı bir ızgara adımı kaydır |
| Sağ tuşla sürükle | Görünümü döndür |
| Orta tuşla ya da Shift + sağ tuşla sürükle | Görünümü kaydır |
| Tekerlek | Yakınlaştır |

| Şematik ve PCB | İşlev |
| --- | --- |
| R, X | Döndür, aynala |
| F (PCB) | Diğer yüze al |
| V, W, / (yol çizerken) | Geçiş deliği ve katman, genişlik, köşe yönü |
| Enter, Esc | Bitir, iptal |
| Orta tuş ya da Boşluk + sürükleme | Kaydır |

## 15. Sık karşılaşılan durumlar

| Durum | Açıklama |
| --- | --- |
| LED yanmıyor | Simülasyonu çalıştırdınız mı? Buton açıksa akım akmaz (Kontroller sekmesi). Sonuçlar › Tanılama bölümünde “bağlanmamış bacak” uyarısı var mı? LED’in yönü: uzun bacak anottur |
| Program çalışmıyor | Kod sekmesinde editörün altına bakın: yanlışın satırı ve açıklaması yazar. Programı değiştirdikten sonra **Karta yükle** gerekir; kartta HEX varsa program yerine o çalışır. LED beklediğiniz bacakta mı? **Bacaklar** listesi neyin nereye bağlı olduğunu gösterir |
| “Kitaplık benzetimde yok” | İleti, aynı işi gören bir kitaplık varsa adını söyler; `#include <` yazınca hazır olanlar listelenir. Bluetooth yoktur: o bölümü çıkarın. WiFi, ESP32 / ESP8266 / Pico W’de sanal ağda çalışır |
| “… ucu boşta” notu | Bacak hiçbir yere bağlı değildir; devrenin gerisi yine de çözülür. Gerekli bir uçsa (besleme, toprak) kablosunu çekin |
| Algılayıcı hep aynı değeri veriyor | Sıcaklık, uzaklık, ışık gibi değerleri **Kontroller** sekmesinden siz verirsiniz |
| Nereden başlayacağımı bilmiyorum | **Devre Kütüphanesi**ni açın (Ctrl+L), “Başlangıç” düzeyini seçin ve bir devre açın: kurulu ve çalışır gelir, açıklaması ne ölçeceğinizi söyler |
| Kart çok büyük kaldı | PCB Tasarımı araç çubuğunda **Kartı Sığdır** (§10) |
| Parça breadboard’a oturmuyor | Bacak aralığı deliklere uymuyordur (yüzey montaj parça, 1,27 mm aralıklı TO-92, çift sıralı başlık). Parçayı tezgâha serbest bırakıp bacaklarına kablo bağlayın ya da aynı parçanın delikli (DIP) kılıfını seçin |
| Parça kendiliğinden döndü | Bıraktığınız yönde bacakları aynı şeride düşecekti; uygulama çeyrek tur çevirdi. Başka bir yön için yerleştirirken R’ye basın |
| Tasarım kontrolü parçanın kendi pedlerinde ihlal veriyor | Genişleme paketinin iki parçasının (4 bacaklı RGB LED, 2×6 mm kristal) bacakları varsayılan tasarım kurallarının izin verdiğinden yakındır (delikler arası uzaklık, halka genişliği; kristalde açıklık). Kartın kural değerlerini PCB özelliklerinden düşürün ya da başka bir parça seçin |
| “Toprak bağlantısı bulunamadı” | Bilgi notudur: gerilimler hangi düğüme göre verildiğini söyler. Kesin bir referans için şemaya toprak simgesi ekleyin |
| AC taraması başlamıyor | Giriş kaynağı gerekir: Fonksiyon Üreteci sekmesinde üretecin iki ucunu bağlayıp çıkışını açın ya da giriş olarak bir pil seçin |
| Lojik analizörde iz yok | Kanalın ağında sayısal bir uç yoktur; analog düğümler için osiloskop kullanın |
| Şemadan bağlantı silinmiyor | Bağlantı tezgâhta fiziksel olarak kuruludur; kabloyu 3D’de sökün |
| Üretim raporu “Engellendi” | Doğrulanmamış bir ayak izi ya da açık bir kural ihlali vardır; rapor hangi parçanın hangi deseni kullandığını yazar. Dosyalar yine de üretilir |
| Parça için “ayak izi kararı” isteniyor | Parçanın kendi ayak izi yoktur ya da karta lehimlenmez (pil, motor). Bildirimdeki **Önerileni Ata** bir bağlantı elemanı atar; başka bir seçim için sağ paneldeki “Şemadan Güncelle” bölümüne bakın |
| Ayak izleri kartın altında duruyor | Aktarılan parçalar kartın dışında bekler: **Otomatik Yerleştir**’e basın ya da kendiniz sürükleyin |
| Simülasyon sekmeleri sığmıyor | Sekme şeridinin iki yanındaki oklara basın ya da 3D görünümle tezgâh arasındaki ayırıcıyı sürükleyin |
| 3D görünüm yavaş | Ayarlar › Performans › görüntü kalitesi “Düşük”; GPU tercihi “Yüksek performans” |
| Uygulama kapandı | Yeniden açın; otomatik kurtarma penceresi kaydedilmemiş çalışmayı önerir |
| Bir şey beklenmedik davrandı | Araçlar › Günlük Klasörünü Aç; günlük yalnızca bu bilgisayardadır |

Uygulama içi kısa yardım: Yardım › Yardım (F1).

## 16. Komut paleti, yerleşimler, geçmiş ve çizim çıktısı

0.13.0 ile gelmiştir; sınırları [KNOWN_LIMITATIONS.md](../KNOWN_LIMITATIONS.md) §3, §5a ve §6a’dadır.

### Komut paleti

**Ctrl+K** (ya da Görünüm › Komut Paleti…) o anda çalıştırılabilen bütün komutları listeler.
Yazdıkça liste süzülür; ↑ / ↓ ile gezilir, Enter çalıştırır, Esc kapatır.

![Komut paleti](screenshots/urun-54-komut-paleti.png)

- Türkçe harf ve büyük/küçük harf ayrımı yoktur (“sematik” → Şematik); baş harfler (“fk” → Farklı
  Kaydet) ve küçük yazım hataları kabul edilir. Son kullandığınız komutlar listenin başındadır.
- `R1` gibi bir referans yazınca projedeki parça bulunur ve seçilir. 3D tezgâh açıkken bir parça adı
  yazınca kütüphanedeki parça tezgâha konmak üzere alınır.
- Seçim gerektiren komutlar (sil, çoğalt, döndür) yalnızca bir şey seçiliyken görünür. Paletten
  yapılan her değişiklik menüden yapılmış gibidir: Ctrl+Z ile geri alınır.

Proje gezginindeki (sol panel › Proje) bir parça, ağ ya da bağlantı satırına ve kütüphanedeki bir
parçaya **sağ tıklayınca** o nesnenin komutları açılır.

![Proje gezgininde sağ tık menüsü](screenshots/urun-55-baglam-menusu.png)

### Yerleşimler ve gezinme

Görünüm menüsünün sonundaki dört hazır yerleşim panelleri işe göre dizer: **Tasarım**,
**Simülasyon**, **Şematik ve PCB**, **Odak** (bütün paneller kapalı). **Geçerli Yerleşimi Kaydet…** o
andaki düzeni (çalışma alanı, açık paneller, genişlikleri) bir adla saklar; en çok sekiz yerleşim
tutulur ve hepsi aynı menüde ve palette listelenir.

Proje sekmesinin üstündeki süzgeç parça, ağ ve bağlantı satırlarını yazdığınız metne göre daraltır
(Ctrl+F doğrudan bu alana gider); satırlar arasında ok tuşlarıyla gezilir. **Alt+←** ve **Alt+→**
daha önce seçtiğiniz nesnelere geri ve ileri gider.

![Proje gezgininde süzgeç](screenshots/urun-61-proje-gezgini-suzgec.png)

### Şematik ve kart çizimi (SVG / PDF)

Dosya menüsünde **Şematiği Çizim Olarak Dışa Aktar (SVG / PDF)…** ve **Kartı Çizim Olarak Dışa
Aktar (SVG / PDF)…**. Pencerenin sağındaki önizleme, yazılacak çizimin kendisidir.

![Şematik çizimi penceresi](screenshots/urun-56-cizim-disa-aktarma-sema.png)

| Seçenek | Açıklama |
| --- | --- |
| Biçim | PDF (yazdırmaya hazır; her şematik sayfası bir sayfa) ya da SVG (vektörel, tek sayfa) |
| Kâğıt, yön, kenar boşluğu | A4, A3, A2, Letter, Tabloid ya da “Çizime göre” (çizimin kendi ölçüsünde sayfa) |
| Ölçek | “Kâğıda sığdır” ya da sabit ölçek (1:2 … 10:1). Kâğıda sığmayan ölçek küçültülür ve pencere bunu söyler |
| Renk | Renkli ya da siyah-beyaz (sayfada yalnızca siyah ve beyaz) |
| Antet | Proje adı, çizim, ölçek, kâğıt, tarih ve sayfa numarası |
| Kartta | Çizilecek katmanlar, alttan (aynalı) görünüm, delik tablosu, ped numaraları |

**Kartın 1:1 baskısı.** Ölçeği 1:1 seçin. Yazdırırken yazıcı penceresinde “gerçek boyut” (%100)
seçili, “sayfaya sığdır” kapalı olsun; baskıdaki ölçek çubuğunu cetvelle denetleyin. Alt bakır için
**Alttan görünüm (aynalı)** açıkken yalnızca *Alt Bakır* ve *Kart Sınırı* katmanlarını ve
*Siyah-beyaz* rengi seçin: bakır bölgeler güncel dolgularıyla, dolu çizilir.

![Alt bakırın kart ölçüsünde sayfaya baskısı](screenshots/urun-62-cizim-alt-bakir-baski.png)

Çizim bir üretici dosyası değildir; üretim için §11’deki Gerber paketi kullanılır.

### Simülasyon geçmişi

Alt paneldeki **Geçmiş** sekmesi, bu projede biten her analizin özetini tutar: zaman, analiz,
durum ve ölçülen değerler. Uygulama kapatılıp açıldığında liste yerindedir. İki çalışmayı
işaretleyip **Karşılaştır** deyince her büyüklüğün iki çalışmadaki son değeri, farkı ve yüzde farkı
yan yana gösterilir; devre arada değişmişse belirtilir. **CSV olarak dışa aktar…** bütün geçmişi
bir tabloya yazar.

![Simülasyon geçmişi](screenshots/urun-60-simulasyon-gecmisi.png)

Geçmiş proje dosyasına yazılmaz (uygulama verileri klasöründe tutulur) ve dalga biçimlerini içermez.

### Seri port, CSV ve proje karşılaştırma

- Simülasyon tezgâhındaki **Seri Port** sekmesi Arduino Uno / Nano’nun seri porta yazdıklarını
  gösterir; canlı simülasyonda karta metin gönderilir.
- Osiloskop ekranındaki örnekler ve Grafik sekmesindeki seriler **CSV olarak kaydedilir**.
- Dosya › **Kaydedilen Sürümle Karşılaştır** ve **Proje Dosyasıyla Karşılaştır…** açık projeyle bir
  başka sürümün farklarını listeler; karşılaştırılan dosya açılmaz.

![Seri Port sekmesi](screenshots/urun-30-seri-port.png)

## 17. Araçlar

Sağ üstteki **Araçlar** düğmesi (aynı liste Araçlar menüsünde ve Ctrl+K’da) devreyi çizmek ve çalıştırmak dışındaki her şeyi
toplar. Her araç tezgâhın yanında bir kart olarak açılır; devreniz görünür kalır.

![Araçlar](screenshots/urun-87-araclar.png)

### Yardımcı

- **Yazıdan devre.** “Karanlıkta yanan lamba yap” ya da “20 cm’den yakına gelince öten park sensörü” yazın: önce ne
  anlaşıldığı, parçalar ve program gösterilir; **Tezgâha kur** devreyi kurar. Bu iş uygulamanın içindeki kurallarla,
  internetsiz yapılır. Aynı kutu başlangıç ekranında da vardır.
- **Kod açıklayıcı.** Seçtiğiniz satırı üç düzeyde anlatır: günlük sözlerle, programcı diliyle, yongada ne olduğuyla.
- **Fotoğraftan devre.** Breadboard fotoğrafından parçaları ve bağlantıları okumayı dener. Dil modeli ister ve sonuç bir
  taslaktır: her bağlantıyı gerçek devreyle karşılaştırın.
- **Kendi parçanı ekle.** Biçim, bacaklar, çalışırken değişen değerler ve sade cümlelerle kurallar (“çıkış, basınçla orantılı
  0–5 V verir”). Parça kütüphanede, tezgâhta, şemada, kartta ve simülasyonda çalışır; projeyle birlikte taşınır.

![Kendi parçanı ekle](screenshots/urun-91-kendi-parcan.png)

**Dil modeli isteğe bağlıdır ve kapalı gelir.** Kartın altındaki *Dil modeli* bölümünden açılır: kendi bilgisayarınızda çalışan
bir model (Ollama gibi) ya da bir hizmetin anahtarı. Anahtar Windows’un korumasıyla şifreli saklanır; yazdığınız istek ve
fotoğraf yalnızca siz gönderince o hizmete gider, ücreti sizin hesabınızadır. Modelin yanıtı doğrudan kullanılmaz: parçalar
kütüphanede, program derleyicide denetlenir.

### Öğren

- **Dersler.** 226 devre öğrenme sırasına dizilidir. Her derste devreyi çalıştırır, bir değeri ölçer ve “şimdi şunu dene”
  görevini yaparsınız; uygulama kendisi denetler ve ilerlemenizi hatırlar. **Sonraki ders** ve **önceki ders** düğmeleri vardır.
- **Bulmacalar.** Eksik devreyi en az parçayla tamamlayın; çalışıp çalışmadığı hesaplanır, yani her doğru çözüm geçerlidir.
- **Ödev.** Öğretmen ödevi dosya olarak hazırlar (`.arcodev`), öğrenci çözüp teslim dosyası verir (`.arcteslim`); öğretmen
  dosyaları açınca puanlar kendiliğinden, yeniden hesaplanarak çıkar. Hesap ve sunucu gerekmez.

![Ders](screenshots/urun-94-ders.png)

### Devreyi sına

- **Devremde ne yanlış?** Ters LED, eksik direnç, unutulan toprak, kısa devre gibi sık hataları bulur, parçayı 3D’de gösterir
  ve mümkünse tek tıkla düzeltir (Ctrl+Z ile geri alınır).
- **Tolerans denemesi.** Devreyi gerçek parçalar gibi sapan yüzlerce değerle hesaplar; kaçının beklediğiniz gibi çalıştığını söyler.
- **Pil ömrü.** Devrenin pille yaklaşık kaç saat çalışacağını, pil boşaldıkça değişen gerilimle hesaplar.
- **Arıza bulma.** Devreye gizli bir arıza koyar (kopuk kablo, bozuk parça); ölçerek bulursunuz.

**Yanan parça.** Sınırını belirgin aşan bir parça kararır, duman çıkarır ve çalışmaz olur; üstteki satır nedenini ve ne yapılacağını
söyler, **Yenisini tak** onu değiştirir.

![Sınırı aşan parça](screenshots/urun-93-yanan-parca.png)

### Kod

- **Bloklarla kodlama.** Blokları sürükleyip birleştirin; karşılığı olan Arduino kodu altında satır satır yazılır.
- **Sanal ağ.** ESP32, ESP8266 ve Pico W’nin web sayfasını uygulamanın içinde açar; gönderilen HTTP ve MQTT verilerini gösterir.
  Gerçek ağa hiçbir istek çıkmaz. Üç hazır devre vardır.

| | |
| --- | --- |
| ![Bloklar](screenshots/urun-88-bloklar.png) | ![Sanal ağ](screenshots/urun-95-sanal-ag.png) |

### Sanal dünya

- **Sanal ortam.** Lamba, mum, bardak, engel, el ve mıknatısı fareyle taşıyın; ışık, sıcaklık, uzaklık ve manyetik alan
  algılayıcıları yerlerine göre tepki verir.
- **Robot pisti.** Tezgâhtaki iki motorlu devre bir aracı çizgi üzerinde ya da labirentte sürer; aracın algılayıcılarının gördüğü
  devreye geri gelir. İki hazır araç vardır.

| | |
| --- | --- |
| ![Sanal ortam](screenshots/urun-92-sanal-ortam.png) | ![Robot pisti](screenshots/urun-90-robot-pisti.png) |

### Gerçeğe taşı

- **Karta yükle.** USB ile takılı kartı seçin; programınız derlenip karta yazılır, seri monitör gerçek kartı gösterir. Arduino
  programı için bilgisayarda **Arduino IDE** kurulu olmalıdır (uygulama onun araçlarını kullanır; eksik kart paketi ya da
  kitaplık, siz onaylayınca indirilir). MicroPython programları ve Uno / Nano için hazır HEX dosyaları başka programa gerek
  duymadan yüklenir. **Yükleme, karttaki eski programın yerine geçer.**
- **Dijital ikiz.** Programınız gerçek kartta çalışır ve bacaklarının durumunu bildirir; 3D modeldeki kart onu canlı izler.
- **Montaj kılavuzu.** Devreyi gerçek parçalarla kurmanın adımları, her adımın çizimiyle; yazdırılabilir PDF.
- **Alışveriş listesi.** Parçalar ve adetleri. Fiyatları siz yazarsınız; düğmeler parçayı mağazaların kendi aramasında açar.
- **Kutu tasarımı.** Karta uygun kutu ve kapak, 3D yazıcı için STL.
- **KiCad’e aktar.** Şema ve kart, KiCad projesi olarak.
- **Tanıtım videosu.** Çalışan devrenin çevresinde dönen kısa film (WebM).

### Paylaş

- **Bağlantıyla paylaş.** Devrenin tamamını taşıyan bir bağlantı kopyalar. Karşı taraf onu tarayıcıda ya da Arc Labs’ta açar;
  sunucuya bir şey yüklenmez.
- **Topluluk galerisi.** Başkalarının devrelerini açar. Kendinizinkini göndermek için GitHub hesabı gerekir; gönderilen devre
  onaylanınca listede görünür.
- **Birlikte çalış.** Aynı yerel ağdaki bilgisayarlar aynı tezgâhı canlı düzenler. Biri oturum açar ve sekiz harflik kodu
  söyler; bağlantı bu kodla şifrelenir. Geri al yalnızca kendi yaptıklarınızı geri alır.

**Tarayıcı sürümü:** <https://venarus.github.io/arc-labs/>. Kurulum istemez; Chrome ya da Edge önerilir. Arduino programını gerçek
karta derlemek, dil modeli, fotoğraftan devre ve birlikte çalışma yalnızca kurulan uygulamadadır.
