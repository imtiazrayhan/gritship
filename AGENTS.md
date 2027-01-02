# Project
GritShip is a Mac desktop app for founders and small teams who run a web product. It gives a project a team of AI agents that find their own work, do it, and report on a board.
GritShip is open source under GPL-3.0-only. People can download the Mac app from GitHub Releases or run it from source without an invitation. The README explains both paths. See CONTRIBUTING.md for contributions and SECURITY.md for private reports.
It does not do these things:
- It does not run a server of its own. The agents run on the user's Mac.
- It does not ask for, read, or store an AI plan sign-in. It starts the AI vendor's own installed tool.
- It holds no secret, except the two that a user gives to connect mail: an app password of Gmail and an API key of Resend.
- It does not take payment or check license keys.
- It does not run on Windows or Linux.

Stack: TypeScript 6 on Node.js, Electron 45 for the Mac app, electron-vite 6 to run and build it, React 19 and Vite 8 for the screens. Tests: Vitest 5. Lint: ESLint 10 and Prettier 3. Package manager: npm.

Layout: `src/main` is the app's main process, `src/preload` is the bridge to the page, and `src/renderer` holds the screens: a sidebar, and one screen for each thing. The address of the page says which screen is open, and `src/renderer/src/route.ts` reads it. `src/main/engine` is the agents' engine. A skill of an agent is a folder in `src/main/engine/skills` with a `SKILL.md`, as `src/main/engine/skill.ts` says. Each of the nine jobs has one: `radar`, `beacon`, `topics` for the look of Beacon for new pages, `content` for Beacon writing and editing content tasks, `agents`, `forge`, `review`, `signal` and `helm`. The rules of a job and the form of its answer stay in its request, in the code. Its skill holds the know-how. `src/main/engine/chat.ts` is the chat of the owner with an agent: one job for each message, without a skill. `src/main/engine/direct.ts` keeps what the owner told an agent for all its later work, and each job of that agent gets it. A direction can also be for all agents of the project. Some files of the engine do one task for all the others: `atomic.ts` writes the files that GritShip keeps, such as `board.json`. `fence.ts` puts a text into the request of a job as a block. `redact.ts` masks secrets in what a tool printed. `git.ts` starts git for all work on a clone, and holds the lock of that clone. `html.ts` reads the HTML of strangers. `places.ts` finds the files that an answer names and the repo does not have. `sweep.ts` removes what a crash left. `power.ts` says when the Mac sleeps, is hot, is low on battery or out of memory, and `disk.ts` when its disk has too little room. `hours.ts` says whether a project has its quiet hours. `outer.ts` keeps what GritShip calls out of the network of the user. `moved.ts` gives a project the new address of a repository that moved on GitHub. `diffGate.ts` decides what in a change waits for the owner, and `secrets.ts` looks for secrets before a push. `reading.ts` puts together what the second reader gets, and `standard.ts` finds the files in which the owner of a site keeps rules for its content, the commands that they name, and the plans of what to write next. `written.ts` chooses what such a command wrote that goes into a change. `empty.ts` tells a check that ran no test. `pictures.ts` finds the pages of the website that a change alters, and `src/main/camera.ts` is the window that draws them. `sources.ts` has a job on the web, which gets no file of the project, look for the sources of a new page, and checks each one. `seo.ts` looks at the live site for Beacon, and `domain.ts` at the DNS records of the domain that sends through Resend. In `src/main`, `doctor.ts` says what is missing on the Mac for the work in a repo, `terminal.ts` takes over what the shell of the user has, `quit.ts` holds the question before a quit, `crash.ts` writes the list of crashes, and `place.ts` keeps the place of the window. `src/shared` holds the types that the main process and the page share. The app keeps a user's projects in `~/.gritship/projects`, one folder each, with a log of what the agents did in `activity.json`, the pictures of changes in `pictures`, the chats in `chat.json`, the directions in `directions.json` and what the last run of Radar got, as hashes, in `radar.json`, and the mail connections in `~/.gritship/mail.json`, encrypted with a key in the keychain of the Mac. `build/` holds the icons, and `electron-builder.yml` says how the app is packed. `site/` is the website: the landing page, the docs in `site/docs`, one folder for each page, and the old invitation page in `site/invite`, where an email request is now optional. All of it is static and written by hand, and `test/site.test.ts` checks its links. `test/egress-wiring.test.ts` holds the list of the places where the app itself talks to another computer: a new one makes it fail until somebody judged it and added it there. `api/invite.ts` is the one function of the website: the form posts to it, and it mails each request to hello@gritship.com through Resend. The key of Resend is the variable `RESEND_API_KEY` of the Vercel project, and no file holds it. Vercel deploys the website from a push to `main` that changes `site/`, `api/` or `vercel.json`, as `vercel.json` sets. `.github/workflows/ci.yml` runs lint, the tests and the build on each pull request and on each push to `main`. It runs them on Linux, where a test that needs a Mac skips itself. `.github/workflows/release.yml` makes a release with the app when a version tag is pushed. Before that it starts the packed app once with `test/smoke.mts`. `test/saved` holds the files of a project as version 0.2.0 kept them, and `test/saved.test.ts` reads them: do not change them. `evals/` holds small cases that a developer plays by hand with an AI tool, to see whether a change to a guide or a request helps. They run on the AI plan of the developer, so `evals/run.mjs` starts nothing without `--start`.

# Commands
- Install: `npm install`
- Run: `npm run dev`
- Test: `npm test`
- Test one file: `npm test -- src/main/engine/board.test.ts`
- Lint: `npm run lint`
- Type check: `npm run typecheck`
- Build: `npm run build`
- Make the app: `npm run dist`
- Break lines of the code on purpose and see whether a test notices: `node test/plant.mts faults.mjs`. It works in copies, several side by side, and stops at the first test that fails. Use it in place of a loop of your own. The type `Fault` in that file says what a fault is.

# Work method
- Read the related code before you change it.
- Show a plan first if a change affects more than 3 files.
- Make the smallest change that solves the problem.
- Do not refactor code that is not related to the task.
- If a requirement is not clear, ask. Do not guess.

# Code
- Obey the patterns that are in the repository.
- Do not add an abstraction before two or more places need it.
- Write comments that tell why, not what.

# Tests
- Add a test for each new behavior.
- For each bug, write a test that fails. Then correct the bug.
- Do not delete or weaken a test to make it pass.
- Run test and lint before you say that a task is complete.
- Show the results. If you did not run a test, tell me.

# Cost of the checks
A full run of the tests takes more than a minute and many cores of the Mac, and other sessions run their checks at the same time.
- While you work, run only the test files of the code that you change. Run `npm test` in full one time, when the work is complete.
- `npm run build` runs the type check. Do not run `npm run typecheck` before it.
- Run one check at a time. Do not start a check while another check of yours runs.
- A subagent runs only the test files of its own change. The session that started the subagents runs the full checks one time, after the last of them.
- Do not guess with `sleep` how long a check takes. Run it in the foreground, or wait for its end.
- When a test fails by its timeout, run its file alone before you change code. On a busy Mac a test can fail that passes alone.

# Dependencies and license
- Ask before you add a dependency.
- Check that its license is compatible with GPL-3.0-only and include required notices in the app.
- Do not copy code from a source with an unknown license.

# Security
- Do not commit secrets, tokens, customer data, or internal URLs.
- Put example values in `.env.example`.
- Validate all external input.

# Git
- Use Conventional Commits.
- Do not push, publish, tag, or force-push without approval.

# Public API and documents
- Do not break the public API without approval.
- Update the README and the changelog when behavior changes.
- Do not document a function that does not exist.
