/**
 * The integration examples of docs/integration are executed here, so the code
 * PC 1 is pointed to in INTEGRATION_GUIDE.md is known to work against the
 * current API. The last block checks what each public entry point pulls in.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadExampleSnapshot, runBreadboardExample, runControlledHostExample } from '../docs/integration/controlled-host';
import { verifyExcellon, verifyGerber } from '../src/export/verify';
import { ROOT } from './helpers';

describe('integration example: controlled host (docs/integration/controlled-host.ts)', () => {
  it('runs the whole life cycle with the host as the only owner of the project', async () => {
    const output = mkdtempSync(join(tmpdir(), 'notreda-integration-'));
    try {
      const report = await runControlledHostExample(loadExampleSnapshot(true), output);
      // Loading: the adapter says what it repaired; a wrong schema version is refused with an event.
      expect(report.loadNotes).toEqual(['No PCB document in the snapshot; created an empty one.']);
      expect(report.rejectedSnapshot).toEqual({ ok: false, issues: 1, errorEvents: ['INVALID_DOCUMENT'] });
      // Checks and the netlist for the simulation engine.
      expect(report.erc).toEqual({ errors: 0, warnings: 0 });
      expect(report.simulationNetlist).toEqual({ components: 3, nets: 3, groundNet: 'GND', analysis: 'dc_operating_point' });
      // The edit travelled module -> command -> host -> snapshot -> module; undo is the host's.
      expect(report.valueAfterEdit).toBe('470');
      expect(report.valueAfterHostUndo).toBe('330');
      expect(report.valueAfterHostRedo).toBe('470');
      expect(report.historyRequests).toEqual(['undo', 'redo', 'undo']);
      expect(report.selectionEvents).toBe(1);
      // Schematic -> PCB, routing, DRC.
      expect(report.syncPlan).toEqual({ changes: ['add_footprint', 'add_footprint', 'add_footprint'], destructive: false });
      expect(report.unroutedBeforeRouting).toBe(3);
      expect(report.autoroute).toMatchObject({ status: 'complete', routed: 3, failed: 0 });
      expect(report.autoroute.progressEvents).toBeGreaterThan(0);
      expect(report.drc).toEqual({ errors: 0, warnings: 0, unrouted: 0 });
      // One command per user action, each with the scope a host can route on.
      expect(report.commandScopes).toEqual(['connectivity', 'pcb', 'pcb', 'pcb', 'pcb', 'pcb', 'pcb', 'schematic+connectivity', 'pcb']);
      // Export: every footprint of the board is verified, so nothing blocks it - and it is not called reviewed on its own.
      expect(report.export.status).toBe('not_reviewed');
      expect(report.export.blockers).toEqual([]);
      expect(report.export.unsafeNameRefused).toBe(true);
      const written = readdirSync(output).sort();
      expect(written).toEqual([...report.export.files, 'LED_ve_Direnc_Devresi-uretim.zip'].sort());
      expect(report.export.savedTo.every((path) => dirname(path) === resolve(output))).toBe(true);
      expect(verifyGerber(readFileSync(join(output, 'LED_ve_Direnc_Devresi.GTL'), 'utf8')).ok).toBe(true);
      expect(verifyExcellon(readFileSync(join(output, 'LED_ve_Direnc_Devresi-PTH.DRL'), 'utf8')).ok).toBe(true);
      // A destructive change is listed, left alone without acceptance and applied with it.
      expect(report.destructiveReview.plannedChanges).toEqual(['remove_footprint (destructive)']);
      expect(report.destructiveReview.footprintsAfterUnreviewedApply).toBe(3);
      expect(report.destructiveReview.footprintsAfterAcceptedApply).toBe(2);
      // Copper is never removed as a side effect of removing a footprint.
      expect(report.destructiveReview.tracksAfterAcceptedApply).toBe(report.destructiveReview.tracksBefore);
      expect(report.disposedCallRefused).toBe(true);
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  });

  it('turns breadboard rows and jumper wires into nets, never into footprints', () => {
    const report = runBreadboardExample(loadExampleSnapshot(false));
    expect(report.netsBefore).toBe(4);
    expect(report.netsAfter).toBe(3);
    expect(report.resistorAndLedShareANet).toBe(true);
    expect(report.pcbNetlistComponents).toEqual(['D1', 'J1', 'R1']);
    expect(report.excludedFromPcb).toEqual(['BB1:prototyping', 'JW1:prototyping']);
    expect(report.footprintsPlanned).toEqual(['D1:led_5mm', 'J1:screw_terminal_1x02_p5.08', 'R1:r_axial_p10.16']);
  });
});

interface ImportGraph {
  /** Packages reached through static imports. */
  packages: Set<string>;
  /** Packages reached only after a dynamic import(). */
  lazyPackages: Set<string>;
  files: number;
}

/** Follows the imports of a source file. Type-only imports are erased by the compiler and are ignored. */
function importGraph(entry: string): ImportGraph {
  const packages = new Set<string>();
  const lazyPackages = new Set<string>();
  const seen = new Map<string, boolean>();
  const resolveLocal = (from: string, specifier: string): string | null => {
    const base = resolve(dirname(from), specifier);
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
      if (/\.tsx?$/.test(candidate) && existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  };
  const visit = (file: string, lazy: boolean): void => {
    // A file reached statically stays static even when a dynamic import also leads to it.
    const known = seen.get(file);
    if (known !== undefined && (known === false || lazy)) {
      return;
    }
    seen.set(file, lazy);
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const follow = (specifier: string, viaDynamicImport: boolean): void => {
      const nowLazy = lazy || viaDynamicImport;
      if (specifier.startsWith('.')) {
        const target = resolveLocal(file, specifier);
        if (target) {
          visit(target, nowLazy);
        }
        return;
      }
      const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : (specifier.split('/')[0] as string);
      (nowLazy ? lazyPackages : packages).add(name);
    };
    for (const match of source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      follow(match[1] as string, false);
    }
    for (const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      follow(match[1] as string, true);
    }
  };
  visit(join(ROOT, entry), false);
  for (const name of packages) {
    lazyPackages.delete(name);
  }
  return { packages, lazyPackages, files: seen.size };
}

describe('public entry points', () => {
  it('headless entry and worker need neither React nor Three.js', () => {
    for (const entry of ['src/index.ts', 'src/workers/engine.worker.ts']) {
      const graph = importGraph(entry);
      expect(graph.files, entry).toBeGreaterThan(20);
      expect([...graph.packages].sort(), entry).toEqual(['clipper-lib', 'fflate']);
      expect([...graph.lazyPackages], entry).toEqual([]);
    }
  });

  it('React entry loads Three.js only on demand, through the 3D viewer', () => {
    const graph = importGraph('src/react.ts');
    // The engines are reached through the module instance the host passes in, so the
    // React entry itself only needs React; Three.js sits behind a dynamic import.
    expect([...graph.packages].sort()).toEqual(['react', 'react-dom']);
    expect([...graph.lazyPackages]).toEqual(['three']);
  });

  it('viewer3d entry is the one that requires Three.js', () => {
    const graph = importGraph('src/viewer3d/index.ts');
    expect(graph.packages.has('three')).toBe(true);
    expect(graph.packages.has('react')).toBe(false);
  });

  it('package.json exposes exactly the documented entry points', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; exports: Record<string, unknown>; peerDependenciesMeta: Record<string, { optional: boolean }> };
    expect(manifest.name).toBe('@notreda/pcb-schematic');
    expect(Object.keys(manifest.exports)).toEqual(['.', './react', './viewer3d', './workers/engine.worker', './style.css', './contracts/*', './package.json']);
    expect(Object.keys(manifest.peerDependenciesMeta).sort()).toEqual(['react', 'react-dom', 'three']);
  });
});
