# Licence notices

Checked on 2026-12-02 from the `license` fields and licence files of the installed packages
(`package-lock.json`, lockfile version 3, 201 packages).

## 1. Licence of this package

`@notreda/pcb-schematic` has **no licence yet**. `package.json` says `"private": true` and
`"license": "UNLICENSED"`: nobody outside NOTREDA Labs is granted any right to use, copy or distribute it.
Choosing the commercial or open-source licence of NOTREDA Labs is a decision for the project owner and was
deliberately not made here.

All source code, symbol drawings, footprint definitions, icons, the stroke font and the example projects in this
folder were written for this project (`ASSET_PROVENANCE.json`). No code was copied from other EDA software.

## 2. What is distributed with the module

| Output | Third-party code inside | Notices |
| --- | --- | --- |
| Library build `dist/` (what PC 1 imports) | `clipper-lib` and `fflate`, in `dist/chunks/runTask-*.js` (not minified; the header of `clipper-lib` with its copyright and licence statement is preserved in the file) | Sections 4.1 – 4.3 of this file; it is part of the package (`files` in `package.json`) |
| An application bundle that includes the module (the preview in `dist-preview/`, later the NOTREDA Labs application) | Additionally `react`, `react-dom`, `scheduler` and `three` including `OrbitControls`, `RoomEnvironment` and `GLTFLoader` from `three/examples/jsm`. Minified bundles **strip the licence comments** | Ship this file (or an equivalent notices screen) with the application |
| An Electron application | Electron and Chromium with their own third-party components | Ship `LICENSE` and `LICENSES.chromium.html` from the Electron distribution (`node_modules/electron/dist/`) |

`react`, `react-dom` and `three` are **peer dependencies**: the library build does not contain them; the host
application provides one copy of each. Everything marked "development" below is used only to build and test and
is not part of any output.

## 3. Dependencies

### Direct dependencies

| Package | Version | Licence | Role | Used for |
| --- | --- | --- | --- | --- |
| `clipper-lib` | 6.4.2 | BSL-1.0 (Boost Software License 1.0) | bundled | Polygon clipping and offsetting (copper zones, clearances) |
| `fflate` | 0.8.3 | MIT | bundled | ZIP archive of the manufacturing package |
| `react` | 19.3.1 | MIT | peer | User interface (provided by the host application) |
| `react-dom` | 19.3.1 | MIT | peer | User interface (provided by the host application) |
| `three` | 0.187.0 | MIT | peer | 3D PCB viewer (provided by the host application) |
| `@testing-library/dom` | 10.4.2 | MIT | development | DOM test utilities |
| `@testing-library/react` | 16.3.3 | MIT | development | React test utilities |
| `@types/clipper-lib` | 6.4.0 | MIT | development | Type declarations |
| `@types/node` | 24.19.4 | MIT | development | Type declarations |
| `@types/react` | 19.3.3 | MIT | development | Type declarations |
| `@types/react-dom` | 19.3.0 | MIT | development | Type declarations |
| `@types/three` | 0.187.0 | MIT | development | Type declarations |
| `@vitejs/plugin-react` | 6.3.1 | MIT | development | React support for Vite |
| `ajv` | 8.20.0 | MIT | development | JSON Schema validation in tests and in the catalog script |
| `electron` | 45.6.0 | MIT | development | Preview shell, end-to-end tests, rendering benchmark |
| `gerber-parser` | 4.2.7 | MIT | development | Independent Gerber / drill parser used to validate exports |
| `gerber-plotter` | 4.2.8 | MIT | development | Independent Gerber plotter used to validate exports |
| `happy-dom` | 21.0.4 | MIT | development | DOM for the React tests |
| `pcb-stackup` | 4.2.8 | MIT | development | Independent board renderer used to validate exports |
| `tsx` | 4.23.15 | MIT | development | Runs the TypeScript scripts (examples, catalogs, benchmarks) |
| `typescript` | 7.0.2 | Apache-2.0 | development | Type checker, declaration files |
| `vite` | 8.4.1 | MIT | development | Build tool and development server |
| `vitest` | 5.1.2 | MIT | development | Test runner |

`scheduler` 0.28.0 (MIT, © Meta Platforms, Inc. and affiliates) is a dependency of `react-dom` and ends up in
application bundles together with it.

### All installed packages by licence

| Licence | Packages |
| --- | --- |
| MIT | 155 |
| Apache-2.0 | 26 |
| MPL-2.0 | 12 |
| ISC | 3 |
| BSD-3-Clause | 2 |
| BSL-1.0 (Boost Software License 1.0) | 1 |
| BSD-2-Clause | 1 |
| BlueOak-1.0.0 | 1 |

- The 12 MPL-2.0 packages are `lightningcss` and its platform binaries (a build-time dependency of Vite). They are
  not modified and not distributed.
- The Apache-2.0 packages are development-only: `typescript` with its 20 platform binaries,
  `@dimforge/rapier3d-compat` (a dependency of the type declarations `@types/three`), `aria-query`, `detect-libc`,
  `expect-type` and `sumchecker`. They are not distributed.
- ISC (`inherits`, `picocolors`, `semver`), BSD (`fast-uri`, `source-map-js`, `entities`) and BlueOak-1.0.0
  (`graceful-fs`) packages are development dependencies and are not distributed.
- In the lockfile only `clipper-lib` and `fflate` are production dependencies; every other package is marked as a
  development dependency.
- No package under GPL, LGPL or AGPL is installed. The only weak-copyleft licence present is MPL-2.0
  (`lightningcss`, build time only).

### Obligations that matter for distribution

| Licence | Applies to (distributed) | Obligation |
| --- | --- | --- |
| Boost Software License 1.0 | `clipper-lib` | Include the copyright notices and the licence text in copies of the software in source form (a JavaScript bundle is source form). Section 4.1 |
| JSBN licence (MIT style, extra clause) | The big-integer code inside `clipper-lib` | "All redistributions must retain an intact copy of this copyright notice and disclaimer." Section 4.2 |
| MIT | `fflate`; in applications also `react`, `react-dom`, `scheduler`, `three` | Include the copyright notice and the permission notice in all copies or substantial portions. Sections 4.3 – 4.5 |
| Electron / Chromium | Applications built with Electron | Ship their licence files, see section 2 |

None of these licences restricts commercial use or requires the source code of NOTREDA Labs to be published.
This is a technical summary, not legal advice; have the final distribution reviewed.

Notes on how the information was obtained:

- The `clipper-lib` package declares `"license": "BSL"` and contains no licence file. Its source header (reproduced
  in section 4.1) states "Use, modification & distribution is subject to Boost Software License Ver 1", so `BSL`
  is read as the Boost Software License 1.0, not the Business Source License. The licence text below was
  downloaded from `https://www.boost.org/LICENSE_1_0.txt` on 2026-12-02.
- The JSBN licence text was taken from the `LICENSE` file of the `jsbn` npm package (version 1.1.0), which
  reproduces Tom Wu's licence. The original address named in the source header
  (`http://www-cs-students.stanford.edu/~tjw/jsbn/LICENSE`) could not be reached on 2026-12-02.
- Independent validation tools (`gerber-parser`, `gerber-plotter`, `pcb-stackup`, MIT) and the Python packages
  used by `tests/independent/verify_examples.py` (Shapely, BSD-3-Clause; NumPy, BSD-3-Clause) are only executed
  during testing; nothing of them is included in any output.
- Manufacturer documents cited in `ASSET_PROVENANCE.json` were read for facts (pin functions, dimensions) and
  are not redistributed. Format specifications (Gerber, XNC) are public documents of Ucamco; implementing a file
  format from its specification does not include any of their code.

## 4. Licence texts

### 4.1 clipper-lib 6.4.2

Copyright notices at the top of `clipper.js`:

```
/*******************************************************************************
 *                                                                              *
 * Author    :  Angus Johnson                                                   *
 * Version   :  6.4.2                                                           *
 * Date      :  27 February 2017                                                *
 * Website   :  http://www.angusj.com                                           *
 * Copyright :  Angus Johnson 2010-2017                                         *
 *                                                                              *
 * License:                                                                     *
 * Use, modification & distribution is subject to Boost Software License Ver 1. *
 * http://www.boost.org/LICENSE_1_0.txt                                         *
 *                                                                              *
 * Attributions:                                                                *
 * The code in this library is an extension of Bala Vatti's clipping algorithm: *
 * "A generic solution to polygon clipping"                                     *
 * Communications of the ACM, Vol 35, Issue 7 (July 1992) pp 56-63.             *
 * http://portal.acm.org/citation.cfm?id=129906                                 *
 *                                                                              *
 * Computer graphics and geometric modeling: implementation and algorithms      *
 * By Max K. Agoston                                                            *
 * Springer; 1 edition (January 4, 2005)                                        *
 * http://books.google.com/books?q=vatti+clipping+agoston                       *
 *                                                                              *
 * See also:                                                                    *
 * "Polygon Offsetting by Computing Winding Numbers"                            *
 * Paper no. DETC2005-85513 pp. 565-575                                         *
 * ASME 2005 International Design Engineering Technical Conferences             *
 * and Computers and Information in Engineering Conference (IDETC/CIE2005)      *
 * September 24-28, 2005 , Long Beach, California, USA                          *
 * http://www.me.berkeley.edu/~mcmains/pubs/DAC05OffsetPolygon.pdf              *
 *                                                                              *
 *******************************************************************************/
/*******************************************************************************
 *                                                                              *
 * Author    :  Timo                                                            *
 * Version   :  6.4.2.2                                                         *
 * Date      :  8 September 2017                                                 *
 *                                                                              *
 * This is a translation of the C# Clipper library to Javascript.               *
 * Int128 struct of C# is implemented using JSBN of Tom Wu.                     *
 * Because Javascript lacks support for 64-bit integers, the space              *
 * is a little more restricted than in C# version.                              *
 *                                                                              *
 * C# version has support for coordinate space:                                 *
 * +-4611686018427387903 ( sqrt(2^127 -1)/2 )                                   *
 * while Javascript version has support for space:                              *
 * +-4503599627370495 ( sqrt(2^106 -1)/2 )                                      *
 *                                                                              *
 * Tom Wu's JSBN proved to be the fastest big integer library:                  *
 * http://jsperf.com/big-integer-library-test                                   *
 *                                                                              *
 * This class can be made simpler when (if ever) 64-bit integer support comes   *
 * or floating point Clipper is released.                                       *
 *                                                                              *
 *******************************************************************************/
/*******************************************************************************
 *                                                                              *
 * Basic JavaScript BN library - subset useful for RSA encryption.              *
 * http://www-cs-students.stanford.edu/~tjw/jsbn/                               *
 * Copyright (c) 2005  Tom Wu                                                   *
 * All Rights Reserved.                                                         *
 * See "LICENSE" for details:                                                   *
 * http://www-cs-students.stanford.edu/~tjw/jsbn/LICENSE                        *
 *                                                                              *
 *******************************************************************************/
```

```
Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

### 4.2 JSBN (inside clipper-lib)

```
Licensing
---------

This software is covered under the following copyright:

/*
 * Copyright (c) 2003-2005  Tom Wu
 * All Rights Reserved.
 *
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to
 * the following conditions:
 *
 * The above copyright notice and this permission notice shall be
 * included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS-IS" AND WITHOUT WARRANTY OF ANY KIND, 
 * EXPRESS, IMPLIED OR OTHERWISE, INCLUDING WITHOUT LIMITATION, ANY 
 * WARRANTY OF MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.  
 *
 * IN NO EVENT SHALL TOM WU BE LIABLE FOR ANY SPECIAL, INCIDENTAL,
 * INDIRECT OR CONSEQUENTIAL DAMAGES OF ANY KIND, OR ANY DAMAGES WHATSOEVER
 * RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER OR NOT ADVISED OF
 * THE POSSIBILITY OF DAMAGE, AND ON ANY THEORY OF LIABILITY, ARISING OUT
 * OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * In addition, the following condition applies:
 *
 * All redistributions must retain an intact copy of this copyright notice
 * and disclaimer.
 */

Address all questions regarding this license to:

  Tom Wu
  tjw@cs.Stanford.EDU
```

### 4.3 fflate 0.8.3

```
MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 4.4 React, React DOM and scheduler (application bundles only)

`react` 19.3.1, `react-dom` 19.3.1, `scheduler` 0.28.0:

```
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 4.5 three.js 0.187.0 (application bundles only)

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
