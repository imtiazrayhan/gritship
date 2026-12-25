# Changelog

Changes to GritShip that a user or a contributor can notice. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- The website at [www.gritship.com](https://www.gritship.com): one static page in `site/`.
- The app skeleton: an Electron window with one React screen. The page has no access to Node.js, cannot open other windows, and cannot leave its own address.
- Commands to run, test, lint, type check and build the app.
- The first parts of the agents' engine, in `src/main/engine`: a job goes to its models in the order given. It moves to the next model when one is out of quota, fails, or answers in the wrong shape. A job that may change files starts each model from the folder as it was.
- The engine gives a job to Claude Code or to Google's Antigravity tool (agy), each on the user's own plan. A job gets no shell and no file outside its folder. A new agy version gets no job until it has kept to those limits in a test.
- The first screen, "Connect an AI". The app looks for Claude Code and agy on the Mac. For each it shows whether the tool is installed, signed in and ready, and the Terminal command to run when it is not. From Claude Code it takes only a yes or no and the name of the plan, and it keeps neither. The limits test of agy starts from a button and its result is kept in `~/.cache/gritship`. "Continue" works once one tool is ready, and the screen lists which models do which work.
- The second screen, "Add a project". It takes a link to a GitHub repo or to a website. A repo is cloned into `~/.gritship/projects/<name>/repo` with the git sign-in that the Mac already has, over https or SSH. The app asks for no GitHub sign-in and stores none. When GitHub does not show the repo, the screen says so and gives the command `gh auth login`. A website is added when it answers. Each project is a folder in `~/.gritship/projects` with a `project.json`.
- The screen of one project, which "Open" on a project shows. "Read the project" has an AI read it, on the user's own plan. The clone of a code project is read with reading tools only: no file is changed and no command of the repo is run. A website is read by Claude Code, which can fetch from that site and from no other. The AI says what the product is, who it is for and what it is built with, and for each of the four agents (Radar, Forge, Beacon, Signal) whether it fits and why. The answer is kept as `profile.json` in the folder of the project. The user can correct the description, and a new reading replaces it. To switch an agent on is not built yet.
- A job of the engine can name the only websites that it may fetch from. Claude Code refuses every other address, and a web search with it.
- The docs at [www.gritship.com/docs](https://www.gritship.com/docs): static pages in `site/docs`. They say how to run the app from its source code, what each screen does, what a run of Radar does and what a task holds, which files the app writes on the Mac, and what a job of an AI can touch. The landing page links to them. A test checks that every link of the website leads to a page or a heading that exists, and that every docs page shows the same list of pages.
- The first agent, on the screen of a project. "Run Radar now" has an AI look at the product as it is now and write down what is worth doing next, on the user's own plan. A run fetches the newest state of the repo and reads the clone with reading tools only: no file is changed and no command of the repo is run. A website is read by Claude Code, from that site and from no other. A run adds at most 5 tasks, and a board takes 40. A task has a title, a priority, why it matters, what was seen, what to do, how to tell that it is done, and whether a coder agent could do it alone. A task that the board has already, by its name or by its words, is not added again. The tasks, and how the last run ended, are kept in `board.json` in the folder of the project. A run goes on when the screen is left. No agent runs on a schedule yet, and a task cannot be closed or changed yet.
- A job of the engine can refuse an answer that has the right shape and still cannot be used. The job then moves to the next model. Radar refuses the answer of a model that could read nothing of the product.

### Changed

- The look of the website and of the app. Chrome is now the main color: neutral metal tones from polished silver to graphite take the place of the orange, in light and in dark mode. The website has a top bar that stays in view, larger headings in the middle, rounded tiles and one dark section. The app has rounded cards, capsule buttons and filled status labels. No words and no behavior changed.
- Color accents on the website. Chrome stays the main color. Blue is now the accent: links, the small labels above headings, and the page that is open in the list of the docs. Each agent has a color of its own: Radar blue, Forge violet, Beacon teal, Signal orange. The tiles of the landing page and of the docs have small icons. The app's screens did not change.
- The agents have names of their own. Radar finds the work and was called Board, Forge writes the code and was called Coder, Beacon gets the product found and was called Growth, and Signal reaches out and was called Outreach. Helm, an agent that will lead the other four, is planned and not built yet. Saved files keep the ids that they had, so a project that was read before needs no new reading.

### Fixed

- "Read again" read the clone as it was on the day the project was added. A reading now fetches the newest state of the repo first. When that cannot be fetched, no AI is asked, and the screen says why.
- agy could read nothing in a job's folder under `/private/tmp` when the folder was named by that path. The app closed `/tmp` to it, and on a Mac that is the same place. A closed place that is another name for one that holds the job's folder now stays open. Projects in `~/.gritship/projects` were not affected.
