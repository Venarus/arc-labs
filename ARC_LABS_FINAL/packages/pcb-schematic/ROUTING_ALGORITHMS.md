# Routing algorithms

Three subsystems add copper to a board: interactive manual routing, the automatic router and copper zone filling.
All three use the same shape kernel and the same design rules as the design rule check, and every result is checked
again by DRC, which measures against the exact shapes.

Common foundation:

- **Exact geometry.** Copper shapes are rounded convex polygons in integer nanometres (`src/geometry/shapes.ts`);
  the clearance between two shapes is `dist(coreA, coreB) − rA − rB`, computed analytically.
- **Flattened board.** `flattenPcb` turns the document into shapes with a uniform-grid spatial index
  (`src/geometry/spatialIndex.ts`), so a clearance query only looks at nearby objects.
- **One rule set.** `rules.minClearance`, `minCopperToEdge`, `minTrackWidth`, `minHoleToHole` and the via rules.

## 1. Manual routing (`src/routing`)

`RouteSession` is a pure state machine without DOM dependencies; `PcbController` feeds it pointer and key events.

| Step | Behaviour |
| --- | --- |
| Start | `findRouteStart`: the click must be on copper that has a net (pad, via or track end), preferring the active layer. The route inherits that net |
| Cursor | `snapRoutePoint`: snaps to same-net copper under the cursor (pad centre, via centre, a track end or the closest point on a track — finishing there completes the route), otherwise to the grid |
| Corner shape | `routeCorner`: `45` (one diagonal and one straight segment; `/` flips which comes first), `90` (two orthogonal segments) or `free` (one straight segment) |
| Live check | Every candidate segment goes through `checkTrack`: clearance to copper of other nets on the same layer, distance to the board edge and cutouts. Violations are drawn at their location and the step is **refused** |
| Click | `addCorner` commits the previewed segments as a step |
| Width | `W` cycles 0.2 / 0.25 / 0.4 / 0.6 / 0.8 / 1.0 mm for the next segments; widths below `minTrackWidth` are refused |
| Layer change | `V` → `addVia`: checks `checkVia` (copper clearance on all layers, hole-to-hole distance, edge) and the via size rules, places a via and continues on the next copper layer. On own-net through-hole copper no via is added — only the layer changes |
| Undo | `Backspace` removes the last step (corner or via) |
| Finish | Clicking same-net copper, double click or `Enter`; `Esc` cancels |

The finished route becomes one undoable command (`addCopper`). Because a route can only start on copper with a net
and every segment is checked against all other nets, manual routing cannot create a short or a clearance violation
between different nets. Existing tracks can be selected, deleted, changed in width (`setTrackWidth`) and reshaped by
dragging an end (`moveTrackEnd`).

Limits: stored zone fills are ignored while routing (they are regenerated afterwards, and DRC reports stale
fills); there is no push-and-shove, no walk-around, no arc corners, no differential pairs and no length tuning.

## 2. Automatic routing (`src/autorouting/autorouter.ts`) — experimental

A grid-based maze router with A* search, in the tradition of Lee's algorithm. It routes one two-pin connection of
the ratsnest at a time.

### 2.1 Input

`autoroute(project, footprints, symbols, options, context)` never modifies the project. Options:

| Option | Default | Meaning |
| --- | --- | --- |
| `netIds` | all | Only route these nets |
| `gridMm` | 0.254 | Grid pitch; doubled automatically until the grid has at most 6 000 000 nodes per layer |
| `trackWidth` | `rules.defaultTrackWidth` | Never below `rules.minTrackWidth` |
| `viaDiameter`, `viaDrill` | rule defaults | |
| `allowVias` | `true` | Only relevant with more than one routing layer |
| `layers` | all copper layers | Layers the router may use (for example only the top layer when the bottom layer is a ground plane) |
| `viaCost` | 20 | Cost of a layer change in grid steps |
| `maxExpansionsPerConnection` | 600 000 | A* node expansions per connection (hard limit 4 000 000) |
| `passes` | 2 | Ordering attempts, 1–3 |

### 2.2 Grid and obstacles

- One node every `pitch` over the board's bounding box, one grid per routing layer plus one grid for via positions.
  A node stores `0` (free), `n > 0` (usable only by net `n`) or `−1` (blocked).
- Everything outside the board outline, inside a cutout or closer to the outline or a cutout than
  \( \sqrt{(w/2 + c_{\text{edge}})^2 + p^2/2} + 1\,\mu\text{m} \) is blocked (\(c_{\text{edge}}\) =
  `minCopperToEdge`); via positions keep \( d_{\text{via}}/2 + c_{\text{edge}} + 1\,\mu\text{m} \).
- Every copper shape of the board is stamped with the reach

\[
R_{\text{track}} = \sqrt{\left(\tfrac{w}{2} + c\right)^2 + \tfrac{p^2}{2}} + 1\,\mu\text{m}
\]

  where \(w\) is the track width, \(c\) the clearance and \(p\) the grid pitch. A node closer than
  \(R_{\text{track}}\) to copper of another net is unusable. The \(p^2/2\) term covers the worst point of a move
  between two free nodes (the middle of a diagonal step is \(p/\sqrt{2}\) away from both nodes), so a path on the
  grid keeps the clearance between nodes as well. Vias use \(R_{\text{via}} = d_{\text{via}}/2 + c + 1\,\mu\text{m}\) on
  all layers; bare holes block tracks on every layer, and existing drills block via positions closer than
  `minHoleToHole`.
- Nodes inside copper of the connection's own net are usable only by that net, which is how a route may start on a
  pad and may end on existing copper of the net.

### 2.3 Search

- A* over states `(layer, node)` with eight neighbours. Step cost 1 (orthogonal) or \(\sqrt{2}\) (diagonal), plus
  0.25 for every change of direction, plus `viaCost` for a layer change.
- Heuristic: octile distance to the target pad minus a slack that covers the size of the pad, multiplied by 1.001
  as a tie-breaker (a path can therefore be up to 0.1 % longer than the best path on the grid).
- Start and target are sets of nodes inside the pad copper. A pad that contains no free node (smaller than the
  grid) is reached through a short stub from the nearest free node to the pad centre.
- Open list: binary heap in typed arrays; visited state uses a generation stamp, so no array is cleared between
  connections.

### 2.4 From path to copper and validation

1. Collinear steps are merged into segments; a layer change becomes a via (no via is added when the layer
   changes inside a through-hole pad of the connection itself).
2. **Exact validation**: every segment and via is checked with `checkTrack` / `checkVia` (the functions manual
   routing and DRC use) against the board, and against the copper of other nets that this run already accepted.
   A connection that fails is reported as `validation_failed` and adds no copper.
3. Accepted copper is stamped into the grid so later connections keep their distance.

A connection is therefore never reported as routed when it violates a clearance rule or touches another net.

### 2.5 Ordering and passes

Connections are routed shortest first. When connections fail and another pass is allowed, the grid is rebuilt and
the previously failed connections are routed first; the pass that routed the most connections wins. There is no
rip-up and reroute beyond this.

### 2.6 Result

```ts
{ status: 'complete' | 'partial' | 'failed' | 'cancelled' | 'nothing_to_route',
  routed: RoutedConnection[], failed: FailedConnection[], tracks, vias, stats }
```

| Failure reason | Meaning |
| --- | --- |
| `no_path` | The search space was exhausted without reaching the target |
| `start_blocked` / `target_blocked` | No usable node at a pad (surrounded by foreign copper or outside the board) |
| `no_routing_layer` | The pad has no copper on any layer the router may use |
| `expansion_limit` | The per-connection search budget was used up |
| `validation_failed` | The exact check rejected the grid path |
| `cancelled` | The run was cancelled before this connection |

The result is applied with `buildAutorouteCommand` (one undoable command); `module.autoRoute` returns a job and
`module.applyAutoroute(result)` applies it. Cancellation is cooperative (checked every 4 096 expansions and between
connections): the job resolves with the connections finished so far and `status: 'cancelled'`.

### 2.7 Measured behaviour

Synthetic benchmark boards (`benchmarks/generate.ts`: LED driver stages, half SMD and half through-hole, two
copper layers, grid 0.254 mm), Node.js 24.23.0, one thread, Intel Core i5-11400. Median of three runs with the
range in parentheses. The machine was in normal desktop use during the measurement.

| Components | Board (mm) | Connections | Routed | Vias | Grid nodes per layer | A* expansions | Time (ms) | Cancel latency (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 25 | 63.50 x 40.64 | 38 | 38 | 1 | 40,824 | 58,483 | 42.19 (39.04–45.35) | 0.15 |
| 100 | 99.06 x 71.12 | 158 | 158 | 15 | 110,544 | 465,576 | 230.72 (225.91–257.93) | 1.13 |
| 250 | 152.40 x 116.84 | 398 | 398 | 30 | 278,124 | 4,195,304 | 1684.3 (1484.77–1816.61) | 2.02 |
| 500 | 187.96 x 162.56 | 798 | 798 | 58 | 476,364 | 6,999,972 | 1844.92 (1786.94–1877.15) | 0.7 |

All eleven example projects are routed completely by the autorouter (plus the documented manual tracks of the
two-layer example), pass DRC with zero errors, and were confirmed by the independent Shapely check
(`tests/independent/shapely-report.json`).

### 2.8 Limits — what the autorouter does not promise

- **No completeness.** A solution that needs rip-up of earlier routes, or a finer grid than the board size allows,
  is not found. The benchmark boards are regular and sparse; dense boards will end `partial`.
- **No optimality.** Paths are shortest on the grid for one connection at a time, not globally; there is no
  optimisation of via count or total length after routing.
- Two-pin decomposition: a multi-pin net is routed as the spanning-tree connections of the ratsnest, and a
  connection may end on copper routed earlier for the same net (T-junctions arise that way), but there is no
  Steiner-tree optimisation.
- One track width per run; no net classes, no differential pairs, no length matching, no arcs.
- Stored zone fills are ignored and must be refilled after routing.

## 3. Copper zones (`src/copper-zones/zoneFill.ts`) — experimental

A zone is an outline on one copper layer tied to a net. Filling computes the copper polygons with integer
polygon clipping (Clipper 6.4.2, one unit = 10 nm):

\[
\text{fill} = \Big(\big(\text{outline} \cap \text{board}^{-e}\big) \setminus \text{relief gaps} \cup \text{spokes}\Big) \setminus \bigcup_i \text{obstacle}_i^{+c}
\]

1. **Usable area**: the zone outline intersected with the board outline shrunk by `minCopperToEdge` (cutouts are
   grown by the same amount).
2. **Thermal reliefs** (optional): around every pad of the zone's own net a gap of `thermalRelief.gap` is removed
   and a cross of two spokes (`spokeWidth`, at least the minimum width plus 20 µm) is added back. Vias and tracks
   of the own net are connected solidly.
3. **Obstacles**: every copper shape of another net on the layer, grown by the clearance
   (`max(zone.clearance, rules.minClearance)`) plus a 2 µm safety margin, and every drilled hole whose copper is
   foreign or absent on this layer. Obstacle polygons are **circumscribed** around the exact grown shape (arc
   error 5 µm), so the polygon approximation can only make clearances larger. Zones with a higher priority that
   belong to another net are obstacles too.
4. **Minimum width**: a morphological opening (shrink by half the minimum width, grow again) removes slivers and
   necks narrower than `max(zone.minWidth, rules.minTrackWidth)`.
5. **Islands**: every remaining polygon that does not touch copper of the zone's net (pad, via or track) is an
   isolated island; it is removed and counted (`removedIslands`, reported by `DRC_ZONE_ISLAND`).

The result is stored in the document together with a hash of all inputs. Zones are filled in priority order
(ties by id, deterministic). `fillZones` is cancellable and reports progress; `fillZonesSync` is the synchronous
variant used by the exporter.

Electrical meaning: a filled polygon is real copper for connectivity (it joins the pads it touches), for
clearance checks and for export (Gerber regions with holes). A zone that is drawn but not filled connects
nothing, and DRC says so (`DRC_ZONE_UNFILLED`).

Measured on the benchmark boards (one ground plane over the whole bottom layer, thermal reliefs on, median of
three runs with range):

| Components | Pads | Track segments | Holes in the plane | Fill time (ms) |
| --- | --- | --- | --- | --- |
| 25 | 55 | 112 | 26 | 66.22 (33.06–86.48) |
| 100 | 220 | 462 | 128 | 196.17 (189.46–210.84) |
| 250 | 550 | 1214 | 325 | 249.91 (183.85–273.49) |
| 500 | 1100 | 2479 | 650 | 343.02 (328.24–390.26) |

Not supported (reported, never silently ignored): zones without a net (`DRC_ZONE_UNFILLED`), hatched fills,
per-pad connection overrides, keep-out zones, teardrops, automatic refill while editing (fills become stale and
must be regenerated with "Bölgeleri Yeniden Doldur" or `module.refillZones()`; the exporter always regenerates
stale fills in its working copy). Thermal reliefs follow a simple fixed cross and were not validated against a
manufacturer's requirements.

## 4. Copper connectivity and the ratsnest (`src/pcb/connectivity.ts`)

`analyzeCopper(flat, clearance)`:

1. Union-find over all copper items; two items are joined when they have the same net, share a copper layer and
   their exact shapes touch (distance ≤ 0). Pads with the same number of a footprint flagged
   `internallyConnectedPads` are joined as well.
2. Pairs of items of **different** nets that share a layer and are closer than `clearance` are collected
   (`nearPairs`): distance ≤ 0 is a short, anything else a clearance violation.
3. For every net the pads are grouped by copper island; a minimum spanning tree over the islands (by the distance
   between their closest pads) gives the unrouted connections — the ratsnest lines of the editor and the
   `DRC_UNROUTED` findings.

`copperConnectivity(flat)` caches the zero-clearance analysis per flattened board for the editor.
