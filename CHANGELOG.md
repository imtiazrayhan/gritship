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
- The second screen, "Add a project". It takes a link to a GitHub repo or to a website. A repo is cloned into `~/.gritship/projects/<name>/repo` with the git sign-in that the Mac already has, over https or SSH. The app asks for no GitHub sign-in and stores none. When GitHub does not show the repo, the screen says so and gives the command `gh auth login`. A website is added when it answers. Each project is a folder in `~/.gritship/projects` with a `project.json`. The step after it, in which GritShip reads a project and suggests agents, is not built yet.
