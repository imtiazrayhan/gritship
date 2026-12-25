# Changelog

Changes to GritShip that a user or a contributor can notice. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- The website at [www.gritship.com](https://www.gritship.com): one static page in `site/`.
- The app skeleton: an Electron window with one React screen. The page has no access to Node.js, cannot open other windows, and cannot leave its own address.
- Commands to run, test, lint, type check and build the app.
- The first parts of the agents' engine, in `src/main/engine`: a job goes to its models in the order given. It moves to the next model when one is out of quota, fails, or answers in the wrong shape. A job that may change files starts each model from the folder as it was. No screen uses the engine yet.
- The engine gives a job to Claude Code or to Google's Antigravity tool (agy), each on the user's own plan. A job gets no shell and no file outside its folder. A new agy version gets no job until it has kept to those limits in a test.
