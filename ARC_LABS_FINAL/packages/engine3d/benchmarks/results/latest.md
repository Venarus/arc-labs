# Benchmark results (generated file)

Measured on 2026-12-02T13:29:42.791Z by `npm run benchmark`. Do not edit: the runner overwrites this file.

## Hardware and software

- CPU: 12th Gen Intel(R) Core(TM) i5-12400 (12 logical cores)
- Memory: 7.33 GB (2.38 GB free at start)
- GPU (WebGL): ANGLE (Intel, Intel(R) UHD Graphics 730 (0x00004692) Direct3D11 vs_5_0 ps_5_0, D3D11)
- GPU device: vendor 0x8086, device 0x4692, driver 32.0.101.7088
- Display: 1920 x 1080 @ 75 Hz, scale 1
- OS: Windows_NT 10.0.19045 (Windows 10 Pro), x64
- Electron 45.6.0, Chromium 156.0.8078.114, Node.js 24.23.0, three.js r187
- Window content size: 1600 x 900 CSS pixels

## Frame rate, frame time, draw calls and triangles

"FPS" is the display-synchronised render loop while the camera orbits (2500 ms, capped by the refresh rate); when several passes were needed all of them are listed. "Frame cost" is a complete frame including GPU execution (forced with a one pixel `readPixels`), not capped by the display; it is measured in 3 batches of 100 frames and the batch with the lowest median is reported (all medians are listed). "CPU" is the main-thread part of a frame.

| Quality | Instancing | Components | Wires | View | Canvas (px) | FPS | Passes (FPS) | Interval p95 (ms) | Frame cost median / p95 (ms) | Batch medians (ms) | CPU mean (ms) | Draw calls | Triangles | With shadow pass: draw calls / triangles |
|---|---|---:|---:|---|---|---:|---|---:|---:|---|---:|---:|---:|---:|
| low | on | 50 | 59 | overview | 892 x 667 | 75 | 75 | 13.4 | 2.9 / 4.5 | 2.9, 4.9, 4.6 | 0.337 | 77 | 24778 | - |
| low | on | 50 | 59 | closeup | 892 x 667 | 75 | 75 | 13.4 | 5.1 / 5.3 | 5.1, 5.5, 5.5 | 0.583 | 77 | 24778 | - |
| low | on | 100 | 118 | overview | 892 x 667 | 75 | 75 | 13.4 | 5.8 / 6.7 | 5.8, 5.9, 5.8 | 0.754 | 136 | 49620 | - |
| low | on | 100 | 118 | closeup | 892 x 667 | 75 | 75 | 13.4 | 5.9 / 6.3 | 5.9, 6.8, 6.6 | 0.801 | 136 | 49620 | - |
| low | on | 500 | 572 | overview | 892 x 667 | 75 | 75 | 13.4 | 8.3 / 9.5 | 8.3, 8.4, 8.6 | 1.848 | 590 | 233912 | - |
| low | on | 500 | 572 | closeup | 892 x 667 | 75 | 75 | 13.4 | 7.5 / 8.5 | 11.5, 7.5, 9.1 | 1.571 | 407 | 228522 | - |
| low | off | 50 | 59 | overview | 892 x 667 | 75 | 75 | 13.4 | 2.7 / 3.2 | 2.7, 5.5, 5.5 | 0.37 | 183 | 24778 | - |
| low | off | 50 | 59 | closeup | 892 x 667 | 75 | 75 | 13.4 | 5.2 / 7.3 | 5.2, 5.4, 5.4 | 0.688 | 183 | 24778 | - |
| low | off | 100 | 118 | overview | 892 x 667 | 75 | 75 | 13.4 | 5.8 / 7.5 | 5.8, 7.1, 6.1 | 0.937 | 364 | 49620 | - |
| low | off | 100 | 118 | closeup | 892 x 667 | 75 | 75 | 13.4 | 6.6 / 9.1 | 8, 7.8, 6.6 | 1.052 | 364 | 49620 | - |
| low | off | 500 | 572 | overview | 892 x 667 | 75 | 75 | 13.4 | 8.7 / 9.5 | 8.7, 9.7, 9.8 | 2.806 | 1803 | 233912 | - |
| low | off | 500 | 572 | closeup | 892 x 667 | 75 | 75 | 13.4 | 11.5 / 13.3 | 11.5, 11.6, 12.3 | 2.851 | 1149 | 170934 | - |
| medium | on | 50 | 59 | overview | 1116 x 834 | 75 | 75 | 13.4 | 5.6 / 6.4 | 5.6, 9, 7.9 | 0.778 | 78 | 36524 | 155 / 73046 |
| medium | on | 50 | 59 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 6.5 / 7.4 | 6.5, 7.2, 8.4 | 0.698 | 78 | 36524 | 155 / 73046 |
| medium | on | 100 | 118 | overview | 1116 x 834 | 75 | 75 | 13.4 | 7.9 / 9.1 | 10.3, 7.9, 8.1 | 1.004 | 138 | 66868 | 275 / 133734 |
| medium | on | 100 | 118 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 7.3 / 8.1 | 9.8, 7.3, 9 | 0.792 | 137 | 74440 | 273 / 148878 |
| medium | on | 500 | 572 | overview | 1116 x 834 | 75 | 75 | 13.4 | 11.7 / 13 | 11.9, 11.7, 12.6 | 2.671 | 590 | 283162 | 1179 / 566322 |
| medium | on | 500 | 572 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 14 / 15.8 | 14.4, 14, 15.9 | 2.45 | 405 | 319982 | 996 / 651794 |
| medium | off | 50 | 59 | overview | 1116 x 834 | 75 | 75 | 13.4 | 5.4 / 6 | 5.4, 5.6, 9 | 0.567 | 184 | 36524 | 367 / 73046 |
| medium | off | 50 | 59 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 6 / 6.5 | 6.7, 7.1, 6 | 0.428 | 184 | 36524 | 367 / 73046 |
| medium | off | 100 | 118 | overview | 1116 x 834 | 73 | 73 | 13.5 | 6.3 / 14.9 | 6.3, 9.1, 6.7 | 1.042 | 366 | 66868 | 731 / 133734 |
| medium | off | 100 | 118 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 8.2 / 11.1 | 8.2, 9.8, 10.8 | 1.326 | 366 | 74440 | 731 / 148878 |
| medium | off | 500 | 572 | overview | 1116 x 834 | 75 | 75 | 13.4 | 12 / 14.2 | 14.3, 12, 12.9 | 3.46 | 1803 | 283162 | 3605 / 566322 |
| medium | off | 500 | 572 | closeup | 1116 x 834 | 75 | 75 | 13.5 | 15.3 / 17.1 | 16.3, 15.3, 16.9 | 3.601 | 1154 | 257890 | 2964 / 589702 |
| high | on | 50 | 59 | overview | 1116 x 834 | 75 | 75 | 13.4 | 5.8 / 6.2 | 5.8, 8.9, 10.7 | 0.699 | 78 | 53506 | 155 / 107010 |
| high | on | 50 | 59 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 7.8 / 8.9 | 8.5, 7.8, 8.2 | 0.819 | 78 | 53506 | 155 / 107010 |
| high | on | 100 | 118 | overview | 1116 x 834 | 75 | 75 | 13.4 | 8.9 / 9.6 | 10.8, 8.9, 11.7 | 1.316 | 137 | 94220 | 273 / 188438 |
| high | on | 100 | 118 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 8.4 / 9.1 | 11.6, 8.6, 8.4 | 1.201 | 137 | 111110 | 273 / 222218 |
| high | on | 500 | 572 | overview | 1116 x 834 | 75 | 75 | 13.4 | 10.3 / 11.5 | 12.2, 10.3, 12.2 | 2.388 | 590 | 374866 | 1179 / 749730 |
| high | on | 500 | 572 | closeup | 1116 x 834 | 75 | 75 | 13.4 | 14.1 / 17.1 | 14.4, 14.8, 14.1 | 1.855 | 413 | 466410 | 1012 / 951858 |
| high | off | 50 | 59 | overview | 1116 x 834 | 75 | 75 | 13.5 | 5.9 / 14.1 | 7.4, 5.9, 6.4 | 1.043 | 184 | 53506 | 367 / 107010 |
| high | off | 50 | 59 | closeup | 1116 x 834 | 73 | 73 | 13.6 | 5.9 / 11 | 5.9, 7.1, 7.1 | 0.66 | 184 | 53506 | 367 / 107010 |
| high | off | 100 | 118 | overview | 1116 x 834 | 71.4 | 71.4 | 13.6 | 7.1 / 10.1 | 10.2, 7.1, 11.7 | 1.322 | 366 | 94220 | 731 / 188438 |
| high | off | 100 | 118 | closeup | 1116 x 834 | 70.2 | 70.2 | 26.7 | 8.9 / 10.7 | 8.9, 9.4, 13.3 | 1.451 | 366 | 111110 | 731 / 222218 |
| high | off | 500 | 572 | overview | 1116 x 834 | 75 | 75 | 13.4 | 14 / 19.1 | 16.7, 14, 16.7 | 4.892 | 1803 | 374866 | 3605 / 749730 |
| high | off | 500 | 572 | closeup | 1116 x 834 | 53.3 | 53.3, 42.7, 39.9 | 40 | 14.6 / 16.7 | 14.6, 18, 20.4 | 3.131 | 1511 | 428870 | 3321 / 902354 |

## Scene loading, editing, idle rendering and memory

| Quality | Instancing | Components | Load + first frame (ms) | Edit median / p95 (ms) | Moved parts / wires | Idle frames | GPU geometries / textures / programs | JS heap (MB) | Renderer process (MB) | GPU process (MB) | Input idle (s) | Processors busy (%) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| low | on | 50 | 11 | 7.9 / 9.4 | 31 / 40 | 0 in 1201 ms | 92 / 2 / 4 | 11.7 | 112 | 260.7 | 1663 | 14.6 |
| low | on | 100 | 11.2 | 8.9 / 12.5 | 31 / 40 | 0 in 1207 ms | 151 / 2 / 4 | 11.3 | 125.5 | 261.2 | 1675 | 14.3 |
| low | on | 500 | 21.9 | 12.8 / 15.6 | 31 / 40 | 0 in 1204 ms | 605 / 2 / 4 | 17.4 | 154.6 | 296.5 | 1689 | 14.4 |
| low | off | 50 | 9.1 | 7.8 / 9 | 31 / 40 | 0 in 1205 ms | 78 / 2 / 4 | 11.9 | 127.3 | 271.9 | 1700 | 15.3 |
| low | off | 100 | 12.1 | 10.3 / 11.9 | 31 / 40 | 0 in 1203 ms | 137 / 2 / 4 | 11.3 | 138.8 | 268.7 | 1712 | 14.8 |
| low | off | 500 | 34.4 | 15.2 / 16.7 | 31 / 40 | 0 in 1201 ms | 594 / 2 / 4 | 18.5 | 167.8 | 314.6 | 1727 | 12.5 |
| medium | on | 50 | 18 | 13.4 / 18.1 | 31 / 40 | 0 in 1212 ms | 88 / 4 / 8 | 12.2 | 125.2 | 337.6 | 1740 | 15.2 |
| medium | on | 100 | 18.1 | 12 / 14.9 | 31 / 40 | 0 in 1206 ms | 148 / 4 / 8 | 11.8 | 136.6 | 342.3 | 1754 | 14.1 |
| medium | on | 500 | 37.3 | 22.8 / 25.8 | 31 / 40 | 0 in 1205 ms | 605 / 4 / 8 | 19.1 | 153.5 | 380.2 | 1771 | 12.9 |
| medium | off | 50 | 12.9 | 9.8 / 10.9 | 31 / 40 | 0 in 1210 ms | 79 / 4 / 7 | 12.4 | 122.8 | 343.2 | 1784 | 14.7 |
| medium | off | 100 | 21.7 | 14.4 / 16.7 | 31 / 40 | 0 in 1209 ms | 139 / 4 / 7 | 11.9 | 135.3 | 348.5 | 1797 | 15.3 |
| medium | off | 500 | 44 | 24.6 / 29.7 | 31 / 40 | 0 in 1217 ms | 605 / 4 / 7 | 20.2 | 167.4 | 380.6 | 1815 | 12.9 |
| high | on | 50 | 18 | 14.1 / 16.6 | 31 / 40 | 0 in 1212 ms | 79 / 4 / 8 | 12.4 | 125.9 | 379.2 | 1829 | 13.1 |
| high | on | 100 | 27.7 | 15.4 / 20 | 31 / 40 | 0 in 1212 ms | 147 / 4 / 8 | 12.2 | 137.2 | 390.5 | 1843 | 12.4 |
| high | on | 500 | 51.9 | 24 / 27.1 | 31 / 40 | 0 in 1209 ms | 605 / 4 / 8 | 21.4 | 158.9 | 431 | 0 | 15.9 |
| high | off | 50 | 23.5 | 18.9 / 36.1 | 31 / 40 | 0 in 1213 ms | 79 / 4 / 7 | 12.6 | 125.3 | 401.3 | 0 | 33.2 |
| high | off | 100 | 38.8 | 16.8 / 19.7 | 31 / 40 | 0 in 1211 ms | 147 / 4 / 7 | 12.3 | 137.7 | 405.9 | 0 | 36.6 |
| high | off | 500 | 73.2 | 30.6 / 37.7 | 31 / 40 | 0 in 1213 ms | 605 / 4 / 7 | 22.6 | 154.5 | 401.8 | 0 | 34 |

## Start-up and asset loading

| Quality | Instancing | Window start to ready (ms) | All test assets, wall time (ms) | First scene incl. shader compilation, 12 components (ms) |
|---|---|---:|---:|---:|
| low | on | 247 | 19.6 | 36.2 |
| low | off | 230 | 17.1 | 34.7 |
| medium | on | 228 | 15.8 | 43.7 |
| medium | off | 238 | 18 | 41.6 |
| high | on | 256 | 22 | 45.7 |
| high | off | 364 | 27.4 | 48.8 |

Per asset (first configuration, loaded concurrently; fetch + parse + validation + unit conversion):

| Definition | Load time (ms) |
|---|---:|
| notreda.test.breadboard-830 | 19.3 |
| notreda.test.breadboard-400 | 13 |
| notreda.test.breadboard-170 | 9.8 |
| notreda.test.arduino-compatible-uno | 15 |
| notreda.test.resistor-axial | 11.5 |
| notreda.test.led-5mm-red | 18.1 |
| notreda.test.led-5mm-green | 13.8 |
| notreda.test.capacitor-electrolytic | 16.2 |
| notreda.test.push-button-6mm | 17.6 |
