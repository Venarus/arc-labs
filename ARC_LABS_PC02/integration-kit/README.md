# integration-kit - connecting @notreda/engine3d to @notreda/core

**Türkçe.** Bu klasör, 3D motorunu NOTREDA Labs çekirdek uygulamasına (PC 1) bağlamak için
gerekenleri içerir. Çekirdeğe eklenecek **tek dosya** `core/src/integration/adapters/engine3d.adapter.ts`
dosyasıdır; `npm run core:install -- --apply` onu yerine kopyalar. Önce denemek için
`npm run core:trial` çekirdeğin geçici bir kopyasında her şeyi kurar ve motoru çalışan
uygulamanın içinde dener; çekirdeğin kendi klasörü değişmez. Adımlar ve ayrıntılar:
`../INTEGRATION_GUIDE.md`, bölüm A.

**English.** What is needed to connect the 3D engine to the NOTREDA Labs core application
(PC 1). The only file that goes into the core is the adapter; everything else here is for
trying and checking the connection. Steps and details: `../INTEGRATION_GUIDE.md`, part A.

| Folder | Content | Goes into the core? |
|---|---|---|
| `core/src/integration/adapters/engine3d.adapter.ts` | The adapter file: exports `createEngine3DModule()` as a `NotredaModule<'@notreda/engine3d'>` | **Yes** - to `<core>/src/integration/adapters/` |
| `optional-test-library/src/integration/adapters/components.adapter.ts` | **Temporary.** Offers the nine test components of the engine as a component library, so that something can be placed before PC 3's library exists. Needs `assets/test` in `<core>/module-assets/test` | Only for trials. Delete it when the real `components.adapter.ts` arrives |
| `core-host/` | Trial page: the core's project session, reducer, validators and module registry (imported from the core folder) with the engine in real WebGL. Driven by `scripts/e2e-core-main.mjs` | No |
| `typecheck/assignability.ts` | Compile-time check of the module object, host context, commands and viewport against the core's types (`npm run typecheck:core`) | No |

Commands, run in the package folder:

```
npm run core:install                          show what would be copied (writes nothing)
npm run core:install -- --apply               copy the adapter file into ../NOTREDA_LABS_PC01
npm run core:install -- --apply --test-library   also the temporary test library and its assets
npm run core:install -- --apply --remove      take the copied files out again
npm run core:trial                            everything in a temporary copy of the core, then the
                                              engine inside the running application (15 checks)
npm run typecheck:core                        types against the sources of the core
npm run verify:core                           types + trial page (23 checks)
```

`--core <folder>` names another core folder for the install and trial scripts.

The adapter files and `scripts/install-into-core.mjs` are part of the packed package, so they
are also available from `node_modules/@notreda/engine3d/` after the package was installed in
the core.
