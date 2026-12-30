# Contributing to GritShip

Try GritShip on a project you can share. A helpful first issue describes one task you kept, dismissed or had to correct, and why. Please use a small example with invented data. [Report security problems privately](SECURITY.md).

## Run it locally

Fork the repository and clone your fork. Use a Mac with Apple silicon and macOS 13 or newer. CI uses Node.js 24. From the project folder, run these commands.

```sh
npm ci
npm run dev
```

Use a disposable project for experiments. Adding it starts a scan on your AI plan. Read [Your first project](README.md#your-first-project) before you choose automation settings.

You can run the automated tests without signing in to an AI tool. On Linux, tests that need macOS skip themselves.

## Good places to start

- **A confusing setup step.** Update the HTML in [site/docs](site/docs) and run `npm test -- test/site.test.ts`. Serve [site](site) as the web root to preview it without a build. Only the optional invitation form needs the settings in [`.env.example`](.env.example).
- **An agent missed something.** Add a small case in [evals](evals/README.md) and explain what the agent should have noticed. `node evals/run.mjs` lists the cases. Adding `--start` uses your AI plan.
- **A bug.** Write a failing test beside the code, then make the smallest change that passes it. The [engine](src/main/engine) runs jobs, [preload](src/preload) exposes the bridge, and the [renderer](src/renderer/src) draws the screens.

## Edit an agent skill

Each [job guide](src/main/engine/skills) has a `SKILL.md`. Keep the name and one-line description in the header. The job request in the engine sets permissions and the answer format. The guide explains how to do the work.

Every request for that job includes the guide. Keep it short and put longer examples in separate Markdown files. Tell the agent when to read them. [Skill tests](src/main/engine/skill.test.ts) check references and size limits. To measure the effect of a guide, compare the same [evaluation cases](evals/README.md#compare-results) with and without `--bare`.

## Send a pull request

1. Start a branch from `main`. For a large change or a new dependency, open an issue first so we can agree on scope and check the license.
2. Follow [AGENTS.md](AGENTS.md) and the patterns in the files you change. Leave the compatibility fixtures in `test/saved` intact.
3. Run the affected tests while you work. Before submitting, run `npm test`, `npm run lint` and `npm run build` one at a time. The build includes the type check.
4. Use a Conventional Commit such as `fix(helm): respect quiet hours after wake`. Explain how to reproduce the problem, what changed, and which checks you ran. Mention any checks you skipped.
5. For a change in behavior, update the [README](README.md) and [changelog](CHANGELOG.md). Keep the README focused on getting started. Put detailed instructions in the [docs](site/docs).

Review diffs and screenshots for private data. Keep credentials, customer data, internal URLs, and real project files out of issues and pull requests. Submit only work you have the right to share under [GPL-3.0-only](LICENSE).

## Mac releases

For a local smoke test, run `npm run dist` and then `node test/smoke.mts dist/mac-arm64/GritShip.app`. The test starts the app with a temporary home folder and checks that the window responds. Local builds use an ad hoc signature.

The [release workflow](.github/workflows/release.yml) runs on a version tag such as `v1.2.0` matching [package.json](package.json). It checks the code, signs the app and disk image, submits the image to Apple for notarization, attaches the ticket, and verifies the first launch before publishing.

Maintainers should restrict the `mac-release` GitHub environment to version tags (`v*`) and configure these environment secrets.

- `CSC_LINK` holds the Base64-encoded, password-protected Developer ID Application `.p12` with its private key. `CSC_KEY_PASSWORD` holds its export password.
- `APPLE_TEAM_ID` selects the signing team. `APPLE_ID` and `APPLE_APP_SPECIFIC_PASSWORD` authenticate [Apple notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow). Use a dedicated app-specific password.

A separate job uses the `GRITSHIP_UPDATE_SIGNING_KEY` Actions secret to sign the final disk image name and SHA-256 digest. It publishes the Ed25519 signature alongside the image as `.dmg.sig`. Existing installations need an update signed with their current key before they can accept a new public key in [src/main/download.ts](src/main/download.ts).
