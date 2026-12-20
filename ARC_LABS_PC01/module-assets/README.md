# module-assets

Modüllerin çalışma zamanında yüklediği varlıkların kökü (GLB modelleri, küçük resimler,
semboller, WASM dosyaları). Bağımsız PC 1 derlemesinde boştur.

- Uygulama bu klasörü `notreda://app/module-assets/<göreli-yol>` adresinden sunar.
- `ComponentDefinition.assets` içindeki yollar bu köke **görelidir**
  (ör. `components/resistor/axial.glb`).
- Yalnızca güvenli göreli yollar sunulur; `..`, sürücü harfi veya mutlak yol reddedilir.
- Paketleme sırasında klasör `resources/module-assets` altına kopyalanır.

Entegrasyon adımları için `INTEGRATION_GUIDE.md` dosyasına bakın.
