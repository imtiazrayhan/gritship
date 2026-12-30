# GritShip

GritShip gives your web product a team of AI agents that run on your Mac. They find work, do it, and report back on a board.

[Download for Mac](https://github.com/imtiazrayhan/gritship/releases/latest) · [Run from source](#run-from-source) · [Website](https://www.gritship.com) · [Docs](https://www.gritship.com/docs)

Radar can spot a bug in your signup flow and Forge can open a pull request with a fix and a regression test. Beacon improves pages for search and Signal drafts outreach emails. You can [chat with the team](https://www.gritship.com/docs/chat), inspect changes, and leave instructions on tasks.

GritShip is free, open source, and in early development. You bring your own AI plan.

## Install

You need an Apple silicon Mac running macOS 13 or newer, Git, and a signed-in [AI tool](https://www.gritship.com/docs/connect-an-ai). Choose Claude Code, Codex CLI, or Google Antigravity CLI. Website-only projects and web searches require Claude Code.

1. Download the `.dmg` under **Assets** on the [latest GitHub release](https://github.com/imtiazrayhan/gritship/releases/latest). No invitation needed.
2. Open the disk image, drag GritShip to **Applications**, and open it from there.
3. For Codex, select **AI tools → Use Codex**. For automatic pull requests, sign in to the GitHub CLI with `gh auth login`.

## Your first project

Paste a GitHub repository and choose a user action, such as “A buyer can complete checkout.” **Find one bug** checks your Git identity, GitHub CLI sign-in and test setup before asking an AI to inspect the code. Use a repository with a supported package manager and a test script. Your AI provider receives the request and [the files the tool reads](https://www.gritship.com/docs/what-a-job-can-touch).

- The investigation gets up to six AI tool starts, including retries. It stops if it cannot identify a credible defect.
- For a fix, inspect the diff, a regression test that failed on the original code and passed with the patch, the repository checks and a second review. **Open PR** pushes the branch and requests a pull request. You decide whether to merge.
- **Ongoing maintenance** lets agents work repeatedly and push eligible branches and open PRs. The default limit is one unfinished change. Set it to two or three in Helm. Website-only projects use the separate website scan.

A live website URL enables monitoring. You can authorize automatic PR merges or direct pushes to the default branch separately in **Settings → Project automation**. Without a live URL, a direct push has no site check or automatic rollback. An older release setting with no record of consent waits for confirmation.

Closing the window keeps GritShip running. Turn off [Autopilot](https://www.gritship.com/docs/add-a-project#automation) to pause new work or choose **Stop all running jobs** to end current work.

## Run from source

Use Node.js 22.12 or newer. CI uses Node.js 24.

```sh
git clone https://github.com/imtiazrayhan/gritship.git
cd gritship
npm ci
npm run dev
```

To build a local installer, install the Xcode Command Line Tools, quit the development app, and run `npm run dist`. The `.dmg` appears in `dist/`.

## Contribute

[Share first-run feedback](https://github.com/imtiazrayhan/gritship/issues/new?template=first-run.md) · [Contributing guide](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Report a security issue privately](SECURITY.md)

## License

Copyright © 2026 GritShip. The source and app in this release are distributed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`), without warranty. Earlier releases retain their own licenses.

Third-party software keeps its own licenses. The Mac app includes the required third-party notices. The website’s Poppins fonts use the [SIL Open Font License](site/fonts/OFL.txt).
