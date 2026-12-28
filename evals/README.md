# Evaluating the built-in agents

Run `node evals/run.mjs --held` to preview all 35 cases. The five everyday cases still run by default when you opt in. Use a case name to select a single case, including one from the held set.

Only `--start` starts AI jobs. Each case uses your plan for two jobs and a third if the first two disagree. The full set can take 70 to 105 jobs. CI refuses to run the command.

The cases use made-up repositories, board conversations, pull requests and publisher pages. Signal receives the text of a simulated search and two page fetches. The jobs have no web tools. Graders inspect saved files or structured answers and never execute generated code.

## Compare results

These commands only preview the selection.

```sh
node evals/run.mjs --json --tool codex radar-signup sentinel-cents
node evals/run.mjs --json --tool codex --bare radar-signup sentinel-cents
```

Add `--start` to each command when you want the paid comparison. Keep the case names and tool the same. Use `--bare` to remove the guides. Redirect standard output to a local file to keep the JSON report.

The report gives the case, role, model, guides and outcome. Each trial includes the elapsed milliseconds, job and retry counts, action counts by type, and reported input, cached and output tokens. A third trial breaks a tie and counts separately from a retry. Some tools report fewer actions or omit usage. Missing usage is counted separately, with `tokens: null` when no counts were available.

An unanswered job makes the case `unjudged`. A failed or unjudged case sets a nonzero exit code. JSON omits prompts, answers, error messages, file paths and action targets. Run without `--json` for local diagnostic text.
