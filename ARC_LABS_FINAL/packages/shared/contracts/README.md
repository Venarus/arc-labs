# contracts — NOTREDA Labs paylaşılan veri sözleşmesi (1.0.0)

Bu klasör sözleşmenin **makinece okunur** biçimini içerir ve diğer dört modüle olduğu gibi
verilebilir. İnsan tarafından okunur açıklama: [`../SHARED_CONTRACT.md`](../SHARED_CONTRACT.md).

| Yol | İçerik |
| --- | --- |
| `schemas/<varlık>.schema.json` | Her paylaşılan varlık için kendi kendine yeterli JSON Schema (draft 2020-12) |
| `schemas/notreda-contract.bundle.schema.json` | Tüm tanımları `$defs` altında içeren tek dosya |
| `typescript/types.ts`, `typescript/version.ts` | TypeScript arayüzlerinin kopyası |
| `examples/*.json` | Şemalara uyan örnek belgeler (testlerde doğrulanır) |

Yayımlanan on iki varlık: `Project`, `ComponentDefinition`, `ComponentInstance`,
`PinDefinition`, `PinReference`, `Net`, `Wire`, `Transform3D`, `SimulationRequest`,
`SimulationResult`, `SchematicDocument`, `PcbDocument`.

## Kaynak ve üretim

Şemaların tek kaynağı `src/shared/contract/schemas.ts` dosyasıdır. Bu klasördeki dosyalar
ondan üretilir:

```bat
npm run contracts:generate   :: dosyaları yeniden üretir
npm run contracts:check      :: güncel değilse hata verir
```

Birim testleri şunları doğrular:

- Her şema Ajv 8 (draft 2020-12, `strict: true`) ile derlenir.
- `examples/` ve `assets/samples/` altındaki her belge hem uygulamanın kendi doğrulayıcısı hem
  de Ajv ile geçerlidir.
- Geçerli belgelerin sistematik olarak bozulmuş binlerce türevinde iki doğrulayıcı aynı
  kararı verir.
- Bu klasördeki JSON dosyaları TypeScript kaynağıyla birebir aynıdır.

## Örneklerdeki değerler

`simulation-result.example.json` bir simülasyon çıktısı **değildir**; ideal gerilim bölücü
için analitik olarak hesaplanmış biçim örneğidir
(\(V_{ORTA} = 10\,\mathrm{V} \cdot \tfrac{1\,\mathrm{k\Omega}}{1\,\mathrm{k\Omega} + 1\,\mathrm{k\Omega}} = 5\,\mathrm{V}\),
\(I = \tfrac{10\,\mathrm{V}}{2\,\mathrm{k\Omega}} = 5\,\mathrm{mA}\)).
