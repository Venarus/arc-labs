/**
 * Opens the exported files with KiCad itself (kicad-cli) and compares what it reads with the project: the
 * same parts, the same nets on the sheet and on the board, no errors in its checks. Needs an installed KiCad;
 * run with `npm run verify:kicad`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { kicadCase, type KicadCase } from '../support/kicadCircuits';
import { workspaceRoot } from '../support/library';

const CIRCUITS = ['led-on-direnci', 'npn-anahtar-led', 'gerilim-bolucu', 'karanlikta-yanan-led', 'arduino-trafik-isigi', 'zener-regulatoru', 'role-ile-yuk-anahtarlama', 'kararsiz-multivibrator'];

function findCli(): string {
  if (process.env.KICAD_CLI) return process.env.KICAD_CLI;
  const bases = ['C:/Program Files/KiCad', path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'KiCad')].filter((base) => existsSync(base));
  const versions = bases.flatMap((base) => readdirSync(base).map((version) => ({ base, version }))).sort((a, b) => Number(b.version) - Number(a.version));
  const found = versions.map(({ base, version }) => path.join(base, version, 'bin', 'kicad-cli.exe')).find((candidate) => existsSync(candidate));
  if (!found) throw new Error('kicad-cli was not found: set KICAD_CLI');
  return found;
}

const out = path.join(workspaceRoot, '.tmp', 'kicad');

/** Groups of pins of a netlist KiCad wrote, "R1.2" sorted. */
function netsOf(text: string): string[] {
  const nets = text.slice(text.indexOf('(nets')).split(/\(net\s/).slice(1);
  return nets
    .map((net) => [...net.matchAll(/\(node\s+\(ref "([^"]+)"\)\s+\(pin "([^"]+)"\)/g)].map((match) => `${match[1]}.${match[2]}`).sort())
    .filter((pins) => pins.length > 1)
    .map((pins) => pins.join(' '))
    .sort();
}

function expectedNets({ eda, id: _id }: KicadCase, numberOf: (componentId: string, pinId: string) => string): string[] {
  const reference = new Map(eda.components.map((component) => [component.id, component.reference]));
  const drawn = new Set(eda.schematic.sheets.flatMap((sheet) => sheet.symbols.map((symbol) => symbol.componentId)));
  return eda.nets
    .map((net) => [...new Set(net.pins.filter((pin) => drawn.has(pin.componentId)).map((pin) => `${reference.get(pin.componentId)}.${numberOf(pin.componentId, pin.pinId)}`))].sort())
    .filter((pins) => pins.length > 1)
    .map((pins) => pins.join(' '))
    .sort();
}

export async function main(argv: string[]): Promise<number> {
  const cli = findCli();
  rmSync(out, { recursive: true, force: true });
  const run = (args: string[]): string => execFileSync(cli, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  let failures = 0;
  for (const id of argv.length > 0 ? argv : CIRCUITS) {
    const found = await kicadCase(id);
    const folder = path.join(out, id);
    mkdirSync(folder, { recursive: true });
    for (const file of found.result.files) {
      mkdirSync(path.dirname(path.join(folder, file.name)), { recursive: true });
      writeFileSync(path.join(folder, file.name), file.content);
    }
    const name = (found.result.files[0]?.name ?? '').replace('.kicad_pro', '');
    const problems: string[] = [];
    const { createEdaBench } = await import('../support/eda');
    const { Lab } = await import('../support/lab');
    const bench = createEdaBench(await Lab.create('pins', { expansions: true }));
    const numberOf = (componentId: string, pinId: string): string => {
      const component = found.eda.components.find((entry) => entry.id === componentId);
      const symbol = component ? bench.module.symbols.symbolForComponent(component) : undefined;
      const pin = symbol?.units.flatMap((unit) => unit.pins).find((entry) => entry.id === pinId);
      return pin ? pin.number || pin.id : pinId;
    };
    try {
      run(['sch', 'export', 'netlist', '--output', path.join(folder, 'netlist.net'), path.join(folder, `${name}.kicad_sch`)]);
      const actual = netsOf(readFileSync(path.join(folder, 'netlist.net'), 'utf8'));
      const expected = expectedNets(found, numberOf);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        problems.push(`nets differ\n    missing: ${JSON.stringify(expected.filter((net) => !actual.includes(net)))}\n    extra: ${JSON.stringify(actual.filter((net) => !expected.includes(net)))}`);
      }
      run(['sch', 'erc', '--format', 'json', '--severity-all', '--output', path.join(folder, 'erc.json'), path.join(folder, `${name}.kicad_sch`)]);
      const erc = JSON.parse(readFileSync(path.join(folder, 'erc.json'), 'utf8')) as { sheets: { violations: { type: string; severity: string; description: string }[] }[] };
      const ercCounts: Record<string, number> = {};
      for (const violation of erc.sheets.flatMap((sheet) => sheet.violations)) ercCounts[`${violation.severity}:${violation.type}`] = (ercCounts[`${violation.severity}:${violation.type}`] ?? 0) + 1;
      let drcCounts: Record<string, number> = {};
      let parity = 0;
      let unconnected = 0;
      let joined = 0;
      if (existsSync(path.join(folder, `${name}.kicad_pcb`))) {
        run(['pcb', 'drc', '--format', 'json', '--severity-all', '--schematic-parity', '--output', path.join(folder, 'drc.json'), path.join(folder, `${name}.kicad_pcb`)]);
        const drc = JSON.parse(readFileSync(path.join(folder, 'drc.json'), 'utf8')) as { violations: { type: string; severity: string }[]; unconnected_items: { items: { description: string }[] }[]; schematic_parity: { type: string; severity: string }[] };
        drcCounts = {};
        for (const violation of [...drc.violations, ...drc.schematic_parity]) drcCounts[`${violation.severity}:${violation.type}`] = (drcCounts[`${violation.severity}:${violation.type}`] ?? 0) + 1;
        parity = drc.schematic_parity.length;
        // Legs that are joined inside a part (a button, the GND pins of a board) need no copper between them.
        unconnected = drc.unconnected_items.filter((entry) => {
          const parts = entry.items.map((item) => /\b([A-Z]{1,3}\d+)\b(?!.*\b[A-Z]{1,3}\d+\b)/.exec(item.description)?.[1]);
          return parts.some((part) => part === undefined) || new Set(parts).size !== 1;
        }).length;
        joined = drc.unconnected_items.length - unconnected;
      } else problems.push('no board file');
      const errors = [...Object.keys(ercCounts), ...Object.keys(drcCounts)].filter((key) => key.startsWith('error:'));
      if (errors.length > 0) problems.push(`errors: ${errors.join(', ')}`);
      if (unconnected > 0) problems.push(`${unconnected} unconnected`);
      console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${id}: ${actual.length} nets, ERC ${JSON.stringify(ercCounts)}, DRC ${JSON.stringify(drcCounts)}, parity ${parity}${joined > 0 ? `, ${joined} joined inside a part` : ''}`);
    } catch (error) {
      problems.push(String((error as { stderr?: string }).stderr ?? error).slice(0, 400));
      console.log(`FAIL ${id}`);
    }
    for (const problem of problems) console.log(`  - ${problem}`);
    if (problems.length > 0) failures += 1;
    bench.dispose();
  }
  return failures === 0 ? 0 : 1;
}
