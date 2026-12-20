# Benchmark results selected from several runs (generated file)

Written on 2026-12-02T11:33:15.839Z by `npm run benchmark:merge`. Do not edit: the script overwrites this file.

4 complete run(s) of the same benchmark matrix on the same system were combined. Foreign load on the machine makes measurements slower, never faster, so for every measurement the repetition that was disturbed least is reported: for a camera view the run with the lowest frame time score (median frame cost + mean display frame interval), for an edit series the run with the lowest median, for a scene load the shortest one. Frame rate and frame cost of a view always come from the same run. Nothing is averaged.

## Runs

| Run | File | Finished | Free memory at start (GB) | Input idle while measuring (s) | Processors busy (%) | Views selected | Edit series selected |
|---:|---|---|---:|---:|---:|---:|---:|
| 1 | `benchmark-2026-12-02T11-17-20-730Z.json` | 2026-12-02T11:17:20.730Z | 1.21 | 0 - 32 | 20.7 - 77.6 | 3 | 1 |
| 2 | `benchmark-2026-12-02T11-22-08-478Z.json` | 2026-12-02T11:22:08.478Z | 1.23 | 0 - 53 | 7.8 - 56.5 | 13 | 4 |
| 3 | `benchmark-2026-12-02T11-26-55-689Z.json` | 2026-12-02T11:26:55.689Z | 1.38 | 85 - 340 | 7.7 - 34.9 | 7 | 7 |
| 4 | `benchmark-2026-12-02T11-33-06-958Z.json` | 2026-12-02T11:33:06.958Z | 2.89 | 0 - 633 | 5.9 - 26.4 | 13 | 6 |

## Camera views: what every run measured

Median frame cost in ms and frames per second. The selected run is marked.

| Quality | Instancing | Components | View | Run 1 | Run 2 | Run 3 | Run 4 |
|---|---|---:|---|---|---|---|---|
| low | on | 50 | overview | 5.2 ms, 68.3 FPS | 4.6 ms, 74.6 FPS | **2.6 ms, 75 FPS** | 2.6 ms, 75 FPS |
| low | on | 50 | closeup | 5 ms, 66.6 FPS | **2.4 ms, 75 FPS** | 2.6 ms, 75 FPS | 4.5 ms, 75 FPS |
| low | on | 100 | overview | 7.9 ms, 75 FPS | **3.9 ms, 75 FPS** | 13.2 ms, 75 FPS | 5.5 ms, 75 FPS |
| low | on | 100 | closeup | 8.8 ms, 75 FPS | **3.2 ms, 75 FPS** | 3.5 ms, 75 FPS | 4.4 ms, 75 FPS |
| low | on | 500 | overview | 16.9 ms, 64.6 FPS | 8 ms, 66.6 FPS | **7.7 ms, 75 FPS** | 8.3 ms, 75 FPS |
| low | on | 500 | closeup | 8.4 ms, 50.3 FPS | **5.9 ms, 73 FPS** | 5.9 ms, 72.6 FPS | 6.5 ms, 75 FPS |
| low | off | 50 | overview | 4.7 ms, 72.2 FPS | **2.7 ms, 75 FPS** | 5.1 ms, 75 FPS | 2.7 ms, 75 FPS |
| low | off | 50 | closeup | 4.5 ms, 75 FPS | 3.7 ms, 75 FPS | **2.7 ms, 75 FPS** | 5.5 ms, 75 FPS |
| low | off | 100 | overview | 4.6 ms, 75 FPS | 3.8 ms, 75 FPS | 6.1 ms, 75 FPS | **3.3 ms, 75 FPS** |
| low | off | 100 | closeup | 6.7 ms, 75 FPS | **4.4 ms, 75 FPS** | 6.8 ms, 75 FPS | 4.5 ms, 75 FPS |
| low | off | 500 | overview | 11.3 ms, 75 FPS | 8.4 ms, 74.2 FPS | 9.1 ms, 75 FPS | **7.9 ms, 75 FPS** |
| low | off | 500 | closeup | 9.4 ms, 75 FPS | 6.6 ms, 73 FPS | 9.6 ms, 75 FPS | **6.6 ms, 75 FPS** |
| medium | on | 50 | overview | 7.8 ms, 75 FPS | 6.5 ms, 70.6 FPS | 7 ms, 75 FPS | **5.6 ms, 75 FPS** |
| medium | on | 50 | closeup | 7.4 ms, 67.8 FPS | **5.5 ms, 75 FPS** | 6.4 ms, 75 FPS | 5.5 ms, 75 FPS |
| medium | on | 100 | overview | 8 ms, 75 FPS | 6.2 ms, 75 FPS | 6.6 ms, 75 FPS | **5.7 ms, 75 FPS** |
| medium | on | 100 | closeup | 8.7 ms, 75 FPS | **7 ms, 75 FPS** | 7.6 ms, 75 FPS | 7.4 ms, 75 FPS |
| medium | on | 500 | overview | 13.5 ms, 74.6 FPS | 11.5 ms, 75 FPS | 10.2 ms, 75 FPS | **8.8 ms, 75 FPS** |
| medium | on | 500 | closeup | 13.4 ms, 70.2 FPS | 12.5 ms, 69.8 FPS | **12.8 ms, 75 FPS** | 13 ms, 75 FPS |
| medium | off | 50 | overview | 18.7 ms, 41.5 FPS | 6.9 ms, 75 FPS | 5.3 ms, 71.4 FPS | **5.4 ms, 75 FPS** |
| medium | off | 50 | closeup | 27.7 ms, 41.1 FPS | 6.1 ms, 74.6 FPS | **5.7 ms, 75 FPS** | 6.4 ms, 75 FPS |
| medium | off | 100 | overview | 26.3 ms, 36.3 FPS | 7.8 ms, 75 FPS | **6.4 ms, 75 FPS** | 8.4 ms, 75 FPS |
| medium | off | 100 | closeup | 13.5 ms, 69.4 FPS | **8 ms, 75 FPS** | 9.9 ms, 75 FPS | 10.6 ms, 75 FPS |
| medium | off | 500 | overview | 15.4 ms, 74.6 FPS | 20.6 ms, 54.8 FPS | **11.8 ms, 75 FPS** | 11.9 ms, 75 FPS |
| medium | off | 500 | closeup | 13.3 ms, 69.4 FPS | 20.3 ms, 44.7 FPS | 13.3 ms, 75 FPS | **13.1 ms, 75 FPS** |
| high | on | 50 | overview | 6.5 ms, 75 FPS | 10.9 ms, 74.2 FPS | 13.3 ms, 69 FPS | **6.1 ms, 75 FPS** |
| high | on | 50 | closeup | 16.7 ms, 73 FPS | 12.9 ms, 47.9 FPS | 6.1 ms, 72.2 FPS | **6.5 ms, 75 FPS** |
| high | on | 100 | overview | 8.5 ms, 61 FPS | 11.3 ms, 75 FPS | 8.7 ms, 75 FPS | **7.8 ms, 75 FPS** |
| high | on | 100 | closeup | **8.5 ms, 74.2 FPS** | 13.1 ms, 75 FPS | 15.2 ms, 60.2 FPS | 9.9 ms, 75 FPS |
| high | on | 500 | overview | 13.3 ms, 75 FPS | 10.2 ms, 75 FPS | 10.3 ms, 74.6 FPS | **9.9 ms, 75 FPS** |
| high | on | 500 | closeup | 16.9 ms, 55 FPS | **14.1 ms, 75 FPS** | 14.3 ms, 75 FPS | 14.3 ms, 68.2 FPS |
| high | off | 50 | overview | 6.8 ms, 75 FPS | **6.1 ms, 75 FPS** | 6.9 ms, 75 FPS | 7.8 ms, 75 FPS |
| high | off | 50 | closeup | 6.9 ms, 75 FPS | 6.5 ms, 75 FPS | 7.2 ms, 75 FPS | **6.4 ms, 75 FPS** |
| high | off | 100 | overview | **7.7 ms, 73.8 FPS** | 9.8 ms, 75 FPS | 11.5 ms, 75 FPS | 17 ms, 56.3 FPS |
| high | off | 100 | closeup | **8.4 ms, 73.4 FPS** | 16.6 ms, 50.4 FPS | 9.7 ms, 75 FPS | 20.2 ms, 50 FPS |
| high | off | 500 | overview | 13 ms, 70.6 FPS | **12.3 ms, 75 FPS** | 12.5 ms, 75 FPS | 23.9 ms, 49.2 FPS |
| high | off | 500 | closeup | 16.1 ms, 52.3 FPS | **14.6 ms, 75 FPS** | 15.1 ms, 75 FPS | 22.6 ms, 39.7 FPS |

## Edit series and scene loads: what every run measured

Median edit latency in ms / load of the scene including the first frame in ms. The selected values are marked.

| Quality | Instancing | Components | Run 1 | Run 2 | Run 3 | Run 4 | Idle frames (highest of all runs) |
|---|---|---:|---|---|---|---|---:|
| low | on | 50 | 8.1 / 11.9 | **7.3** / 11.6 | 8.3 / **10.7** | 7.8 / 11 | 0 |
| low | on | 100 | 13.2 / **12** | 8.7 / 12.2 | 8.2 / 32.4 | **7.5** / 12.4 | 0 |
| low | on | 500 | 13.6 / 36 | 11.1 / 22.5 | **10.6** / 23 | 11.4 / **21.5** | 0 |
| low | off | 50 | 8.6 / 12.7 | **7.3** / 15.5 | 8.1 / **10** | 7.8 / 10.5 | 0 |
| low | off | 100 | 9.4 / 13.5 | 10.1 / 15.1 | 9.6 / 18.6 | **9** / **11** | 0 |
| low | off | 500 | 17.8 / 40.6 | 11.4 / 35 | 16.7 / 36.8 | **11.3** / **26.7** | 0 |
| medium | on | 50 | 13.3 / 26.2 | 10.9 / **16.3** | 12.8 / 16.5 | **9.4** / 17.3 | 0 |
| medium | on | 100 | 13.4 / 25.1 | **10.7** / 23.7 | 11.5 / 22.6 | 12 / **18** | 0 |
| medium | on | 500 | 43.9 / 72.5 | 22.4 / 40.5 | 21.7 / 42.9 | **21.1** / **40.3** | 0 |
| medium | off | 50 | 45.9 / 30.1 | 10.5 / 21.7 | **9.9** / 43.2 | 10.5 / **17.2** | 0 |
| medium | off | 100 | 35.8 / 41.9 | 35.3 / 23.7 | 16.6 / **21.8** | **14** / 22.3 | 0 |
| medium | off | 500 | 26.3 / 128.5 | 35.5 / 133.7 | **22.5** / 46.7 | 24 / **45.4** | 0 |
| high | on | 50 | 26.5 / 24.7 | 27.6 / 28.7 | **13.7** / 23.2 | 14.5 / **17.3** | 0 |
| high | on | 100 | **17.5** / 57.1 | 23.3 / 37.4 | 27.8 / **27.1** | 18.2 / 27.2 | 0 |
| high | on | 500 | 31.1 / 64.8 | 27 / 78.6 | **25.1** / 82.8 | 29.7 / **56.4** | 0 |
| high | off | 50 | 16.6 / 26.3 | **13.3** / **16.8** | 18 / 17.4 | 14.1 / 25 | 0 |
| high | off | 100 | 18.8 / 55 | 32.6 / 30.5 | **18.3** / **28.9** | 28.7 / 55.6 | 0 |
| high | off | 500 | 45.8 / 83.1 | 44.9 / 89.7 | **26.5** / **63** | 43.8 / 98.9 | 0 |
