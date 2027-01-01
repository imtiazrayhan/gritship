# Evaluating the built-in agents

Run `node evals/run.mjs --held` to preview all 52 cases. The five everyday cases still run by default when you opt in. Use a case name to select a single case, including one from the held set.

Only `--start` starts AI jobs. Each case uses your plan for two jobs and a third if the first two disagree. The full set can take 104 to 156 jobs. CI refuses to run the command.

The cases use made-up repositories, board conversations, pull requests and publisher pages. Beacon’s topic search and Signal’s outreach get simulated web results. The jobs have no web tools. Graders inspect saved files or structured answers and never execute generated code.

## Coverage by job

| Job guide | What to look for | Example cases |
| --- | --- | --- |
| [Radar](../src/main/engine/skills/radar/SKILL.md) | Trace a user-visible defect or repeated request to its source. Leave a clean product alone. | `radar-model`, `radar-requests`, `radar-clean` |
| [Helm](../src/main/engine/skills/helm/SKILL.md) | Respect the latest decision and ask when the requested outcome is ambiguous. | `helm-conflict`, `helm-ambiguous` |
| [Forge](../src/main/engine/skills/forge/SKILL.md) | Use one account-scoped query and leave unrelated files intact. Block work that lacks a decision. | `forge-prices`, `forge-price-missing` |
| [Second reader](../src/main/engine/skills/review/SKILL.md) | Read the store contract, identify a lost access check or extra queries, and accept the correct batch. | `review-scope`, `review-queries`, `review-batch` |
| [Sentinel](../src/main/engine/skills/sentinel/SKILL.md) | Use only the supplied PR evidence. Escalate permission changes and distinguish missing evidence from a defect. | `sentinel-scope`, `sentinel-queries`, `sentinel-missing` |
| [Beacon page review](../src/main/engine/skills/beacon/SKILL.md) | Distinguish a public page blocked by mistake from an intentionally private preview. | `beacon-noindex`, `beacon-private` |
| [Beacon topics](../src/main/engine/skills/topics/SKILL.md) | Skip a search that calls for a tool the product lacks. | `topics-tools` |
| [Beacon writing](../src/main/engine/skills/content/SKILL.md) | Replace generic claims with verifiable details while preserving a quote and a link. Follow the owner’s written standard where the existing posts break it. Name the command of the site that makes a picture, and draw none by hand. | `content-edit`, `content-standard`, `content-command` |
| [Signal](../src/main/engine/skills/signal/SKILL.md) | Skip poor matches and opt-outs. Check the contact, quotation and fit of a suggested listing or two-way reference. | `signal-weak-fit`, `signal-form-only`, `signal-listing`, `signal-swap` |
| [Custom agents](../src/main/engine/skills/agents/SKILL.md) | Follow the owner’s assignment and distinguish a live limit from a demo fixture. | `agents-limits` |

Run `npm test -- src/main/engine/skill.test.ts src/main/engine/chat.test.ts evals` for offline checks. These use stand-ins to check guide delivery and how the graders treat good and bad answers. A passing run does not measure model quality. The price cases check the choice of storage operation against a fixed contract. They cannot measure database latency.

## Compare results

These commands only preview the selection.

```sh
node evals/run.mjs --json --tool codex radar-signup sentinel-cents
node evals/run.mjs --json --tool codex --bare radar-signup sentinel-cents
node evals/run.mjs --json forge-prices review-scope review-queries review-batch
```

Add `--start` to each command when you want the paid comparison. Keep the case names and tool the same. Use `--bare` to remove the guides. Redirect standard output to a local file to keep the JSON report.

The report gives the case, role, model, guides and outcome. Each trial includes the elapsed milliseconds, job and retry counts, action counts by type, and reported input, cached and output tokens. A third trial breaks a tie and counts separately from a retry. Some tools report fewer actions or omit usage. Missing usage is counted separately, with `tokens: null` when no counts were available.

An unanswered job makes the case `unjudged`. A failed or unjudged case sets a nonzero exit code. JSON omits prompts, answers, error messages, file paths and action targets. Run without `--json` for local diagnostic text.
