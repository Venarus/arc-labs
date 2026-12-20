// @ts-check
/**
 * Combines several complete runs of the rendering benchmark into one result.
 *
 *   npm run benchmark            (several times; every run leaves benchmarks/results/benchmark-<time>.json)
 *   npm run benchmark:merge      writes benchmarks/results/selected.json and selected.md
 *   node benchmarks/merge-runs.mjs <run.json> <run.json> ...     to name the runs explicitly
 *
 * Why this exists
 * The benchmark shares the processors and the (integrated) GPU with everything else that runs
 * on the machine. Foreign load makes a measurement slower, never faster. When the machine
 * cannot be left alone for the duration of a run, the same matrix is measured several times
 * and, for every single measurement, the repetition that was disturbed least is kept.
 *
 * What a "measurement" is, and how its repetition is selected
 * - A camera view of a scene: frame rate, frame intervals, frame cost, draw calls and triangles
 *   are measured together and are always taken together from one run - the one with the lowest
 *   "frame time score": median frame cost plus mean frame interval of the display loop
 *   (1000 / FPS), in milliseconds.
 * - The edit series of a scene: the run with the lowest median edit latency.
 * - The load of a scene: the run with the shortest time.
 * - Start-up, asset loading and first scene of a configuration: together, from the run with the
 *   shortest start-up.
 * - Memory, GPU resource counts and scene statistics are not time measurements; they are taken
 *   from the run that supplies the overview of the scene.
 * - Idle frames are not selected at all: the highest count of all runs is reported.
 *
 * What is never done
 * - Nothing is averaged, scaled or estimated. Every number in the output was measured.
 * - The frame rate of one run is never paired with the frame cost of another.
 * - No run is hidden: the output lists what every run measured ("candidates"), and the files of
 *   all runs stay in the results folder.
 *
 * The runs must come from the same system and the same benchmark parameters; otherwise the
 * script stops.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULTS_DIR = fileURLToPath(new URL('./results', import.meta.url));
const VIEW_NAMES = /** @type {const} */ (['overview', 'closeup']);

/** @param {number} value @param {number} [digits] */
function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** What has to be equal for runs to be comparable. @param {any} run */
function comparableKey(run) {
  const { hardware, parameters } = run;
  return JSON.stringify({
    parameters,
    cpu: hardware.cpu,
    logicalCores: hardware.logicalCores,
    totalMemoryGb: hardware.totalMemoryGb,
    os: hardware.os,
    display: hardware.display,
    gpu: hardware.gpu.glRenderer,
    runtime: hardware.runtime,
  });
}

/**
 * Milliseconds per frame of a view: median frame cost plus mean display interval. A view whose
 * display loop could not be measured counts as very slow.
 * @param {any} view
 */
function frameTimeScore(view) {
  const fps = view.presented?.fps ?? 0;
  return round(view.frameCost.p50Ms + (fps > 0 ? 1000 / fps : 1000), 3);
}

/**
 * The entry with the lowest value; the earlier entry wins a tie.
 * @template T
 * @param {T[]} entries
 * @param {(entry: T) => number} valueOf
 */
function lowest(entries, valueOf) {
  return entries.reduce((best, entry) => (valueOf(entry) < valueOf(best) ? entry : best));
}

/** @param {any[]} values */
function range(values) {
  const numbers = values.filter((value) => typeof value === 'number');
  return numbers.length > 0 ? { min: Math.min(...numbers), max: Math.max(...numbers) } : null;
}

/** @param {any} merged */
function toMarkdown(merged) {
  const lines = [];
  const runNumbers = merged.runs.map((/** @type {any} */ _run, /** @type {number} */ index) => `Run ${index + 1}`);
  lines.push('# Benchmark results selected from several runs (generated file)');
  lines.push('');
  lines.push(`Written on ${merged.generatedAt} by \`npm run benchmark:merge\`. Do not edit: the script overwrites this file.`);
  lines.push('');
  lines.push(
    `${merged.runs.length} complete run(s) of the same benchmark matrix on the same system were combined. Foreign load on the machine makes measurements slower, never faster, ` +
      'so for every measurement the repetition that was disturbed least is reported: for a camera view the run with the lowest frame time score ' +
      '(median frame cost + mean display frame interval), for an edit series the run with the lowest median, for a scene load the shortest one. ' +
      'Frame rate and frame cost of a view always come from the same run. Nothing is averaged.',
  );
  lines.push('');
  lines.push('## Runs');
  lines.push('');
  lines.push('| Run | File | Finished | Free memory at start (GB) | Input idle while measuring (s) | Processors busy (%) | Views selected | Edit series selected |');
  lines.push('|---:|---|---|---:|---:|---:|---:|---:|');
  merged.runs.forEach((/** @type {any} */ run, /** @type {number} */ index) => {
    lines.push(
      `| ${index + 1} | \`${run.file}\` | ${run.generatedAt} | ${run.freeMemoryGbAtStart} | ${run.systemIdleSeconds.min} - ${run.systemIdleSeconds.max} | ` +
        `${run.processorsBusyPercent ? `${run.processorsBusyPercent.min} - ${run.processorsBusyPercent.max}` : 'not recorded'} | ${run.viewsSelected} | ${run.editsSelected} |`,
    );
  });
  lines.push('');
  lines.push('## Camera views: what every run measured');
  lines.push('');
  lines.push('Median frame cost in ms and frames per second. The selected run is marked.');
  lines.push('');
  lines.push(`| Quality | Instancing | Components | View | ${runNumbers.join(' | ')} |`);
  lines.push(`|---|---|---:|---|${merged.runs.map(() => '---').join('|')}|`);
  for (const configuration of merged.configurations) {
    for (const scene of configuration.scenes) {
      for (const name of VIEW_NAMES) {
        const cells = merged.runs.map((/** @type {any} */ run) => {
          const candidate = scene.candidates.find((/** @type {any} */ entry) => entry.run === run.file);
          const text = `${candidate[name].frameCostP50Ms} ms, ${candidate[name].fps ?? '-'} FPS`;
          return run.file === scene.views[name].selectedFromRun ? `**${text}**` : text;
        });
        lines.push(`| ${configuration.quality} | ${configuration.instancing ? 'on' : 'off'} | ${scene.components} | ${name} | ${cells.join(' | ')} |`);
      }
    }
  }
  lines.push('');
  lines.push('## Edit series and scene loads: what every run measured');
  lines.push('');
  lines.push('Median edit latency in ms / load of the scene including the first frame in ms. The selected values are marked.');
  lines.push('');
  lines.push(`| Quality | Instancing | Components | ${runNumbers.join(' | ')} | Idle frames (highest of all runs) |`);
  lines.push(`|---|---|---:|${merged.runs.map(() => '---').join('|')}|---:|`);
  for (const configuration of merged.configurations) {
    for (const scene of configuration.scenes) {
      const cells = merged.runs.map((/** @type {any} */ run) => {
        const candidate = scene.candidates.find((/** @type {any} */ entry) => entry.run === run.file);
        const edit = `${candidate.editP50Ms ?? '-'}`;
        const load = `${candidate.loadMs}`;
        return `${run.file === scene.edit?.selectedFromRun ? `**${edit}**` : edit} / ${run.file === scene.loadMs.selectedFromRun ? `**${load}**` : load}`;
      });
      lines.push(
        `| ${configuration.quality} | ${configuration.instancing ? 'on' : 'off'} | ${scene.components} | ${cells.join(' | ')} | ${scene.idle.framesRendered} |`,
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const named = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
  const files =
    named.length > 0
      ? named
      : (await readdir(RESULTS_DIR))
          .filter((name) => /^benchmark-.*\.json$/.test(name))
          .sort()
          .map((name) => join(RESULTS_DIR, name));
  if (files.length === 0) {
    throw new Error(`No benchmark-*.json files in ${RESULTS_DIR}. Run "npm run benchmark" first.`);
  }
  /** @type {Array<{ file: string, data: any }>} */
  const runs = [];
  for (const file of files) {
    runs.push({ file: basename(file), data: JSON.parse(await readFile(file, 'utf8')) });
  }
  const reference = comparableKey(runs[0].data);
  for (const run of runs) {
    if (comparableKey(run.data) !== reference) {
      throw new Error(`${run.file} was measured with other parameters or on another system than ${runs[0].file}; such runs cannot be combined.`);
    }
  }

  const newest = runs[runs.length - 1].data;
  /** @type {Record<string, { views: number, edits: number }>} */
  const selectedCount = Object.fromEntries(runs.map((run) => [run.file, { views: 0, edits: 0 }]));

  const configurations = newest.configurations.map((/** @type {any} */ template) => {
    const perRun = runs.map((run) => {
      const configuration = run.data.configurations.find(
        (/** @type {any} */ entry) => entry.quality === template.quality && entry.instancing === template.instancing,
      );
      if (!configuration) {
        throw new Error(`${run.file} lacks the configuration ${template.quality} / instancing ${template.instancing}.`);
      }
      return { file: run.file, configuration };
    });
    const startup = lowest(perRun, (entry) => entry.configuration.startupMs);

    const scenes = template.scenes.map((/** @type {any} */ templateScene) => {
      const options = perRun.map((entry) => {
        const scene = entry.configuration.scenes.find((/** @type {any} */ candidate) => candidate.requestedComponents === templateScene.requestedComponents);
        if (!scene) {
          throw new Error(`${entry.file} lacks the scene with ${templateScene.requestedComponents} components.`);
        }
        return { file: entry.file, scene };
      });
      for (const option of options) {
        for (const key of ['components', 'wires', 'nets']) {
          if (option.scene[key] !== options[0].scene[key]) {
            throw new Error(`The scene with ${templateScene.requestedComponents} components differs between ${option.file} and ${options[0].file}.`);
          }
        }
      }

      /** @type {Record<string, any>} */
      const views = {};
      for (const name of VIEW_NAMES) {
        const source = lowest(options, (option) => frameTimeScore(option.scene.views[name]));
        views[name] = { ...source.scene.views[name], frameTimeScoreMs: frameTimeScore(source.scene.views[name]), selectedFromRun: source.file };
        selectedCount[source.file].views += 1;
      }
      const withEdit = options.filter((option) => option.scene.edit);
      const editSource = withEdit.length > 0 ? lowest(withEdit, (option) => option.scene.edit.p50Ms) : null;
      if (editSource) {
        selectedCount[editSource.file].edits += 1;
      }
      const loadSource = lowest(options, (option) => option.scene.loadMs.engineLoadAndFirstFrame);
      const context = options.find((option) => option.file === views.overview.selectedFromRun) ?? options[0];

      return {
        requestedComponents: context.scene.requestedComponents,
        components: context.scene.components,
        wires: context.scene.wires,
        nets: context.scene.nets,
        instancesPerDefinition: context.scene.instancesPerDefinition,
        loadMs: { ...loadSource.scene.loadMs, selectedFromRun: loadSource.file },
        views,
        edit: editSource ? { ...editSource.scene.edit, selectedFromRun: editSource.file } : null,
        idle: {
          durationMs: context.scene.idle.durationMs,
          framesRendered: Math.max(...options.map((option) => option.scene.idle.framesRendered)),
          framesRenderedPerRun: options.map((option) => option.scene.idle.framesRendered),
        },
        gpuResources: context.scene.gpuResources,
        scene: context.scene.scene,
        memory: context.scene.memory,
        contextFromRun: context.file,
        candidates: options.map((option) => {
          /** @param {any} view */
          const viewSummary = (view) => ({
            fps: view.presented?.fps ?? null,
            passesFps: view.presented?.passesFps ?? [],
            frameCostP50Ms: view.frameCost.p50Ms,
            frameCostBatchMediansMs: view.frameCost.batchMediansMs ?? [view.frameCost.p50Ms],
            frameTimeScoreMs: frameTimeScore(view),
          });
          return {
            run: option.file,
            overview: viewSummary(option.scene.views.overview),
            closeup: viewSummary(option.scene.views.closeup),
            editP50Ms: option.scene.edit?.p50Ms ?? null,
            loadMs: option.scene.loadMs.engineLoadAndFirstFrame,
            idleFrames: option.scene.idle.framesRendered,
            systemIdleSeconds: option.scene.systemIdleSeconds ?? null,
            processorsBusyPercent: option.scene.processorsBusyPercent ?? null,
          };
        }),
      };
    });

    return {
      quality: template.quality,
      instancing: template.instancing,
      startupMs: startup.configuration.startupMs,
      firstSceneLoadMs: startup.configuration.firstSceneLoadMs,
      webgl: startup.configuration.webgl,
      versions: startup.configuration.versions,
      assetLoad: startup.configuration.assetLoad,
      startupSelectedFromRun: startup.file,
      startupCandidates: perRun.map((entry) => ({
        run: entry.file,
        startupMs: entry.configuration.startupMs,
        assetLoadWallMs: entry.configuration.assetLoad.wallMs,
        firstSceneLoadMs: entry.configuration.firstSceneLoadMs,
      })),
      scenes,
    };
  });

  const merged = {
    generatedAt: new Date().toISOString(),
    generator: 'benchmarks/merge-runs.mjs',
    selection: {
      principle: 'Foreign load makes a measurement slower, never faster. Of the repetitions of a measurement the least disturbed one is reported; nothing is averaged.',
      view: 'frame rate, frame intervals, frame cost, draw calls and triangles together from the run with the lowest frame time score (median frame cost + 1000 / FPS, in ms)',
      edit: 'the run with the lowest median edit latency',
      sceneLoad: 'the run with the shortest load',
      startup: 'start-up, asset loading and first scene together from the run with the shortest start-up',
      context: 'memory, GPU resources and scene statistics from the run that supplies the overview of the scene',
      idle: 'not selected: the highest number of frames of all runs',
    },
    runs: runs.map((run) => {
      const scenes = run.data.configurations.flatMap((/** @type {any} */ configuration) => configuration.scenes);
      return {
        file: run.file,
        generatedAt: run.data.generatedAt,
        freeMemoryGbAtStart: run.data.hardware.freeMemoryGbAtStart,
        systemIdleSeconds: range(scenes.map((/** @type {any} */ scene) => scene.systemIdleSeconds)),
        processorsBusyPercent: range(scenes.map((/** @type {any} */ scene) => scene.processorsBusyPercent)),
        viewsSelected: selectedCount[run.file].views,
        editsSelected: selectedCount[run.file].edits,
      };
    }),
    parameters: newest.parameters,
    hardware: newest.hardware,
    configurations,
  };
  await writeFile(join(RESULTS_DIR, 'selected.json'), `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  await writeFile(join(RESULTS_DIR, 'selected.md'), toMarkdown(merged), 'utf8');
  console.log(`${runs.length} run(s) combined:`);
  for (const run of merged.runs) {
    console.log(`  ${run.file}: ${run.viewsSelected} views and ${run.editsSelected} edit series selected`);
  }
  console.log(`written to ${join(RESULTS_DIR, 'selected.json')}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
