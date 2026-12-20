# Test fixtures

| File | Origin |
| --- | --- |
| `geometry-reference.json` | Distances and areas computed with Python 3 + Shapely (GEOS) on 2026-12-02. Independent of the TypeScript geometry kernel. |
| `datasheet-pinouts.json` | Pin number to function tables transcribed from the manufacturer documents cited in `src/symbols/verification.ts`. |
| `package-reference.json` | Nominal package dimensions from the package standards / manufacturer drawings named inside the file. |

The fixtures are reference DATA. They are not generated from the code under test.
