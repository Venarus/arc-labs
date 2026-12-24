# Kurulum dosyasını imzalama ve kurulumu deneme

Arc Labs'ın dağıtılan dosyaları **imzasızdır**: bu depoda bir kod imzalama sertifikası yoktur. Bu yüzden
Windows, indirilen kurulum programı ilk kez açıldığında "Windows bilgisayarınızı korudu" uyarısı gösterir
(*Ek bilgi → Yine de çalıştır* ile geçilir). Aşağıda uyarının nereden geldiği, imzanın nasıl alınacağı ve
nasıl uygulanacağı yazar. Derleme zinciri imzaya hazırdır; sertifika geldiğinde kodda bir şey değişmez.

## Uyarı neden çıkar

Microsoft SmartScreen iki şeye bakar: dosyayı kimin imzaladığına ve dosyanın (ya da imzalayanın) ne kadar
tanındığına. İmza, "Bilinmeyen yayımcı" yazısının yerine bir ad koyar; tanınırlık ise zamanla, indirmelerle
oluşur. **Pahalı EV sertifikası da uyarıyı artık hemen kaldırmaz**; o da aynı süreçten geçer
([Microsoft: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)).
Yani imza uyarıyı ilk günden yok etmez, ama tanınırlığın sürümden sürüme taşınmasını sağlar: imzasız
dosyada her yeni sürüm sıfırdan başlar.

## Seçenekler

Aralık 2026'da bakılan bilgilerdir; ücret ve koşulları almadan önce kaynağından doğrulayın.

| Yol | Ücret | Kime uyar |
| --- | --- | --- |
| [SignPath Foundation](https://signpath.org/terms.html) | Ücretsiz | OSI onaylı bir lisansla yayımlanan, bakımı süren açık kaynak projeler. Başvuru gerekir; imzalanan dosyanın bu depodan derlendiği denetlenir, her sürüm elle onaylanır. |
| [Certum Open Source Code Signing](https://certum.store/) | Yıllık, düşük ücretli | Kimliğini belgeleyen bireysel geliştirici |
| [Azure Artifact Signing](https://azure.microsoft.com/en-us/products/artifact-signing) | Aylık yaklaşık 10 ABD doları | Kuruluşlar; bireysel geliştiriciler yalnızca ABD ve Kanada'da ([koşullar](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)) |

Bu proje için ilk bakılacak yer SignPath Foundation'dır. **Ön koşulu vardır:** deponun OSI onaylı bir
lisansı olmalıdır. Lisansı seçmek proje sahibinin kararıdır.

## Sertifika dosyasıyla imzalama

`electron-builder` sertifikayı ortam değişkenlerinden alır; yapılandırma dosyasına bir şey yazılmaz.

```powershell
$env:WIN_CSC_LINK = 'D:\guvenli-yer\arc-labs.pfx'
$env:WIN_CSC_KEY_PASSWORD = Read-Host 'Sertifika parolası'
npm run dist
npm run verify:release
```

`npm run dist` uygulamanın `.exe` dosyasını, kaldırma programını ve kurulum programını imzalar, zaman damgası
ekler. `npm run verify:release` imzayı okur ve `release/release-verification.json` içine kimin imzaladığını
yazar. Tek dosyaya bakmak için:

```powershell
Get-AuthenticodeSignature release\Arc-Labs-Setup-*-x64.exe | Format-List Status, SignerCertificate
```

Sertifika bulut hizmetindeyse (SignPath, Azure, Certum SimplySign) anahtar bilgisayara inmez; imzalama
hizmetin kendi aracıyla yapılır. Azure için `apps/desktop/electron-builder.yml` içine `win.azureSignOptions`
eklenir ([electron-builder belgesi](https://www.electron.build/v26/docs/features/code-signing/)).

> Sertifikayı ve parolasını **asla depoya koymayın**. GitHub Actions'ta kullanılacaksa *Settings → Secrets*
> altında saklayın.

### Zincir denendi mi?

Evet, 24 Aralık 2026'da: yalnızca bu deneme için üretilen, hiçbir bilgisayarın güvenmediği geçici bir
sertifikayla `npm run dist` adımı çalıştırıldı. Kurulum programı, kaldırma programı ve uygulama imzalandı,
zaman damgası eklendi; imzalı uygulama `scripts/verify-package.mjs` denetimlerinden geçti. Windows'un böyle bir
sertifikaya verdiği yanıt beklendiği gibi "güvenilmeyen kök"tür. Deneme sertifikası silindi. **Gerçek bir
sertifikayla ve SmartScreen'in tepkisiyle deneme yapılmadı.**

## Kurulumu deneme

`npm run verify:release` kurulum programını **çalıştırmaz**: içindeki dosyaları açar ve denenen uygulamayla
karşılaştırır. Gerçekten kurmak ayrı bir iştir:

- **Temiz bir Windows'ta:** GitHub'da *Actions → Kurulum denemesi*. Yayımlanan kurulum programını Windows
  Server 2025 ve 2022 makinelerinde kurar, başlatır, bir proje dosyasını Windows üzerinden açar, önceki
  sürümün üzerine güncelleme olarak kurar ve kaldırır. Yeni bir sürüm yayımlanınca kendiliğinden çalışır.
- **Kendi bilgisayarınızda:** `node scripts/verify-installer.mjs release\Arc-Labs-Setup-<sürüm>-x64.exe --here`.
  Arc Labs zaten kuruluysa dokunmadan durur.

Denenen her adım `release/installer-verification.json` dosyasına yazılır.

Denenmeyenler: SmartScreen uyarısı (yalnızca internetten indirilen dosyada ve tanınırlığa göre çıkar),
kurulum sihirbazının sayfaları (deneme sorusuz kurulumla yapılır), Windows 10 ve 11'in masaüstü sürümleri.
