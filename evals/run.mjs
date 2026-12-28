// Plays the cases of this folder with an AI tool of this Mac, to see whether a change to a guide or to
// a request makes the work of an agent better. It takes of your own plan, so it starts nothing
// before you say so:
//
//   node evals/run.mjs                      says what it would start
//   node evals/run.mjs --start              plays the cases
//   node evals/run.mjs --start radar-model  plays the cases that you name
//     --tool claude    choose claude, agy or codex
//     --codex-default  compare with the model Codex picks on its own (with --tool codex)
//     --json           output only comparison data, without the text of the jobs
//     --bare           leaves the guides out, to see what they are worth
//     --held           plays the cases as well that are kept for the end of a change
/* global console, process, URL */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

if (process.env.CI) {
  console.error('The evals start AI tools on the plan of a person. They never run in CI.');
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    start: { type: 'boolean' },
    bare: { type: 'boolean' },
    'codex-default': { type: 'boolean' },
    held: { type: 'boolean' },
    json: { type: 'boolean' },
    tool: { type: 'string' },
  },
});
if (values.tool && !['claude', 'agy', 'codex'].includes(values.tool)) {
  console.error('--tool is claude, agy or codex.');
  process.exit(1);
}

if (values['codex-default'] && values.tool !== 'codex') {
  console.error('--codex-default requires --tool codex.');
  process.exit(1);
}

// Vite, and not Node alone: the build of the app puts the guides in, and this does it the same way.
const { module } = await runnerImport(fileURLToPath(new URL('evals.ts', import.meta.url)), {
  configFile: false,
  logLevel: 'error',
});
const cases = module.chosen(positionals, values.held);
if (!values.json) console.log(module.plan(cases));
if (!values.start) {
  if (values.json) console.log(JSON.stringify(module.dryRun(cases)));
  else console.log('Nothing was started. Add --start to play them.');
  process.exit(0);
}

const models = await module.modelsNow();
if (!models) {
  console.error('No AI tool is ready on this Mac.');
  process.exit(1);
}
const results = [];
let wrong = 0;
const took = { input: 0, cached: 0, output: 0 };
for (const one of cases) {
  const selected = module.modelFor(one, models, values.tool);
  if (!selected) {
    console.error(`${values.tool} is not ready on this Mac.`);
    process.exit(1);
  }
  const model = values['codex-default'] ? 'codex' : selected;
  const { stats, judged, error } = await module.evaluate(one, { model, bare: values.bare });
  if (!judged?.right) wrong++;
  results.push(stats);
  const tokens = { input: 0, cached: 0, output: 0 };
  let missing = 0;
  for (const trial of stats.trials) {
    missing += trial.missingUsage;
    for (const key of Object.keys(tokens)) {
      tokens[key] += trial.tokens?.[key] ?? 0;
      took[key] += trial.tokens?.[key] ?? 0;
    }
  }
  if (values.json) continue;
  if (judged) {
    const { right, runs } = judged;
    const good = runs.filter((run) => !run.length).length;
    console.log(`${one.name}, ${model}: ${right ? 'right' : 'wrong'}, ${good} of ${runs.length}`);
    for (const said of new Set(runs.flat())) console.log(`  ${said}`);
  } else console.log(`${one.name}, ${model}: not judged. ${error}`);
  const time = (stats.trials.reduce((sum, t) => sum + t.elapsedMs, 0) / 1000).toFixed(1);
  const unknown = missing ? ', usage unavailable for ' + missing + ' runs' : '';
  console.log(
    `  ${one.models}, ${time}s, ${tokens.input} tokens in, ${tokens.cached} cached, ${tokens.output} out${unknown}`,
  );
}
if (values.json)
  console.log(JSON.stringify({ version: 1, dryRun: false, bare: !!values.bare, results }));
else console.log(`${took.input} tokens in, ${took.cached} cached, ${took.output} out.`);
process.exitCode = wrong ? 1 : 0;
