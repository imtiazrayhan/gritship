# Contributing to GritShip

Try GritShip on a project you can share. A helpful first issue describes one task you kept, dismissed or had to correct, and why. Please use a small example with invented data. [Report security problems privately](SECURITY.md).

## Run it locally

Fork the repository and clone your fork. Use a Mac with Apple silicon and macOS 13 or newer. CI uses Node.js 24. From the project folder, run these commands.

```sh
npm ci
npm run dev
```

The app uses your installed Claude Code or Google Antigravity CLI. Adding a project starts an AI review on your own plan. Use a disposable project for experiments. Agents can push branches and open pull requests during the first run. Leave the live URL blank to keep auto-deploy off.

You can run the automated tests without signing in to an AI tool. On Linux, tests that need macOS skip themselves. To work on the docs, edit the HTML under [site/docs](site/docs) and run `npm test -- test/site.test.ts`.

## Good places to start

- **A confusing setup step.** Describe where you got stuck and update the page that should have helped.
- **An agent missed something.** Add a small case in [evals](evals) and explain what the agent should have noticed. `node evals/run.mjs` lists the cases. Adding `--start` uses your AI plan.
- **A bug.** Write a failing test beside the code, then make the smallest change that passes it. The [engine](src/main/engine) runs jobs, [preload](src/preload) exposes the bridge, and the [renderer](src/renderer/src) draws the screens.

## Send a pull request

1. Start a branch from `main`. For a large change or a new dependency, open an issue first so we can agree on scope and check the license.
2. Follow [AGENTS.md](AGENTS.md) and the patterns in the files you change. Leave the compatibility fixtures in `test/saved` intact.
3. Run the affected tests while you work. Before submitting, run `npm test`, `npm run lint` and `npm run build` one at a time. The build includes the type check.
4. Use a Conventional Commit such as `fix(helm): respect quiet hours after wake`. Explain how to reproduce the problem, what changed, and which checks you ran. Mention any checks you skipped. For a change in behavior, update the README and changelog.

Review diffs and screenshots for private data. Keep credentials, customer data, internal URLs, and real project files out of issues and pull requests. Submit only work you have the right to share under [GPL-3.0-only](LICENSE).
