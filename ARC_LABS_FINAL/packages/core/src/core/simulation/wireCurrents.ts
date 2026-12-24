/**
 * How the current of a net divides over its wires. The simulation knows the current of every pin; the
 * wires of a net are ideal, so what a single wire carries is not part of its result. It follows from the
 * pin currents: whatever enters one end of a net leaves it at the others, and where two wires stand in
 * parallel the current divides as it does over equal wires.
 *
 * Without a loop the answer is exact (Kirchhoff's current law alone). With loops equal resistances are
 * assumed. The function is pure: the 3D bench and the schematic both draw what it returns.
 */

export interface CurrentEdge {
  id: string;
  /** The two places the wire joins; any text that names a place. */
  from: string;
  to: string;
}

/** Below this current a wire counts as carrying none (A). */
export const NEGLIGIBLE_CURRENT = 1e-9;

/**
 * @param edges wires, each between two places
 * @param injected current that enters the wires at a place (A); a pin into which 5 mA flow takes them out: -0.005
 * @returns current of every edge, positive from `from` to `to` (A)
 */
export function edgeCurrents(edges: readonly CurrentEdge[], injected: ReadonlyMap<string, number>): Map<string, number> {
  const result = new Map<string, number>();
  const incident = new Map<string, CurrentEdge[]>();
  for (const edge of edges) {
    result.set(edge.id, 0);
    if (edge.from === edge.to) continue;
    for (const place of [edge.from, edge.to]) {
      const known = incident.get(place);
      if (known) known.push(edge);
      else incident.set(place, [edge]);
    }
  }

  const visited = new Set<string>();
  for (const start of incident.keys()) {
    if (visited.has(start)) continue;
    // One connected group of wires.
    const places: string[] = [start];
    visited.add(start);
    for (const place of places) {
      for (const edge of incident.get(place) ?? []) {
        const other = edge.from === place ? edge.to : edge.from;
        if (!visited.has(other)) {
          visited.add(other);
          places.push(other);
        }
      }
    }
    solveGroup(places, incident, injected, result);
  }
  return result;
}

function solveGroup(places: readonly string[], incident: ReadonlyMap<string, CurrentEdge[]>, injected: ReadonlyMap<string, number>, result: Map<string, number>): void {
  const balance = new Map(places.map((place) => [place, injected.get(place) ?? 0]));
  // The computed pin currents of a net add up to zero but for the tolerance of the solver; the rest is spread evenly.
  const rest = [...balance.values()].reduce((sum, value) => sum + value, 0) / places.length;
  for (const place of places) balance.set(place, (balance.get(place) ?? 0) - rest);

  // Ends first: a place with a single open wire hands everything it has to that wire.
  const degree = new Map(places.map((place) => [place, incident.get(place)?.length ?? 0]));
  const settled = new Set<string>();
  const ends = places.filter((place) => degree.get(place) === 1);
  for (const place of ends) {
    const edge = (incident.get(place) ?? []).find((candidate) => !settled.has(candidate.id));
    if (!edge) continue;
    const amount = balance.get(place) ?? 0;
    const other = edge.from === place ? edge.to : edge.from;
    result.set(edge.id, edge.from === place ? amount : -amount);
    settled.add(edge.id);
    balance.set(place, 0);
    balance.set(other, (balance.get(other) ?? 0) + amount);
    degree.set(place, 0);
    degree.set(other, (degree.get(other) ?? 1) - 1);
    if (degree.get(other) === 1) ends.push(other);
  }

  // What is left are loops: equal wires, solved by conjugate gradients on the potentials of the places.
  const looped = places.filter((place) => (degree.get(place) ?? 0) > 0);
  if (looped.length === 0) return;
  const index = new Map(looped.map((place, position) => [place, position]));
  const open: { edge: CurrentEdge; a: number; b: number }[] = [];
  const seen = new Set<string>();
  for (const place of looped) {
    for (const edge of incident.get(place) ?? []) {
      if (settled.has(edge.id) || seen.has(edge.id)) continue;
      seen.add(edge.id);
      const a = index.get(edge.from);
      const b = index.get(edge.to);
      if (a !== undefined && b !== undefined) open.push({ edge, a, b });
    }
  }
  const multiply = (x: Float64Array): Float64Array => {
    const y = new Float64Array(x.length);
    for (const { a, b } of open) {
      const difference = (x[a] ?? 0) - (x[b] ?? 0);
      y[a] = (y[a] ?? 0) + difference;
      y[b] = (y[b] ?? 0) - difference;
    }
    return y;
  };
  const dot = (x: Float64Array, y: Float64Array): number => x.reduce((sum, value, position) => sum + value * (y[position] ?? 0), 0);
  const potential = new Float64Array(looped.length);
  let residual = Float64Array.from(looped, (place) => balance.get(place) ?? 0);
  let direction = residual.slice();
  let size = dot(residual, residual);
  const target = Math.max(1e-30, size * 1e-20);
  for (let step = 0; step < looped.length * 4 + 20 && size > target; step += 1) {
    const image = multiply(direction);
    const curvature = dot(direction, image);
    if (!(curvature > 0)) break;
    const alpha = size / curvature;
    for (let position = 0; position < potential.length; position += 1) potential[position] = (potential[position] ?? 0) + alpha * (direction[position] ?? 0);
    residual = residual.map((value, position) => value - alpha * (image[position] ?? 0));
    const next = dot(residual, residual);
    const previous = direction;
    direction = residual.map((value, position) => value + (next / size) * (previous[position] ?? 0));
    size = next;
  }
  for (const { edge, a, b } of open) result.set(edge.id, (potential[a] ?? 0) - (potential[b] ?? 0));
}
