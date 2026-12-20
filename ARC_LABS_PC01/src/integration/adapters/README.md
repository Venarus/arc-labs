# Modül adaptörleri / Module adapters

Bu klasör, çekirdek uygulama ile bağımsız geliştirilen dört modül arasındaki
**tek** kayıt sınırıdır. Bağımsız PC 1 derlemesinde klasörde adaptör yoktur ve
uygulama dört modülü de "Yüklü değil" olarak gösterir.

Entegrasyon sırasında her modül için bir dosya eklenir:

| Dosya adı                  | Modül                    |
| -------------------------- | ------------------------ |
| `components.adapter.ts`    | `@notreda/components`    |
| `engine3d.adapter.ts`      | `@notreda/engine3d`      |
| `simulation.adapter.ts`    | `@notreda/simulation`    |
| `pcb-schematic.adapter.ts` | `@notreda/pcb-schematic` |

Her adaptör varsayılan dışa aktarım olarak bir `NotredaModule` nesnesi verir.
Şablon: `adapter.template.txt`. Ayrıntılar: `INTEGRATION_GUIDE.md`.

Dosya eklendiğinde başka hiçbir çekirdek dosyasının değişmesi gerekmez;
adaptörler derleme sırasında otomatik keşfedilir ve tembel (lazy) yüklenir.
