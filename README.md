# GritShip

GritShip gives your web product a team of AI agents that run on your Mac. They find work, do it, and report back on a board.

[Download for Mac](https://github.com/imtiazrayhan/gritship/releases/latest) · [Run from source](#run-from-source) · [Website](https://www.gritship.com) · [Docs](https://www.gritship.com/docs)

Radar can spot a bug in your signup flow and Forge can open a pull request with a fix and a regression test. Beacon improves pages for search and Signal drafts outreach emails. You can [chat with the team](https://www.gritship.com/docs/chat), inspect changes, and leave instructions on tasks.

GritShip is free, open source, and in early development. You bring your own AI plan.

## Install

You need an Apple silicon Mac running macOS 13 or newer, Git, and a signed-in [AI tool](https://www.gritship.com/docs/connect-an-ai). Choose Claude Code, Codex CLI, or Google Antigravity CLI. Website-only projects and web searches require Claude Code.

1. Download the `.dmg` under **Assets** on the [latest GitHub release](https://github.com/imtiazrayhan/gritship/releases/latest). No invitation needed.
2. Open the disk image, drag GritShip to **Applications**, and open it from there.
3. Open **AI tools** and choose your plan to see the setup instructions. For Codex, choose **ChatGPT** and then **Use Codex**. For automatic pull requests, sign in to the GitHub CLI with `gh auth login`.

## Your first project

Paste a GitHub project link or pick a folder linked to GitHub. Describe one thing a person should be able to do. You can choose **Checkout** to fill in “A buyer can complete checkout” and edit it to fit your product.

If you need to connect an AI tool, GritShip keeps the project address and goal in this window while you finish setup. Review the goal and choose **Find one bug**. GritShip checks your Git identity, GitHub CLI sign-in and test setup before asking an AI to inspect the code. Use a repository with a supported package manager and a test script. Your AI provider receives the request and [the files the tool reads](https://www.gritship.com/docs/what-a-job-can-touch).

- The investigation gets up to six AI tool starts, including retries. It stops if it cannot identify a credible defect.
- Follow the scan in **Today**. If no clear defect is found, choose **Done** or **Check another action**. A different action gets up to six new AI tool starts. **Work → Scan results** keeps the last 20 checks that found no clear defect, even after you enable maintenance. If a fix is ready, choose **Inspect fix and checks** to see the changed files, a regression test that failed before the fix and passed afterward, the repository checks and a second review. **Open PR** sends the branch to GitHub for review in a pull request. You decide whether to merge.
- **Ongoing maintenance** lets agents work repeatedly and push eligible branches and open PRs. The default limit is one unfinished change. Set it to two or three in Helm. Website-only projects use the separate website scan.

To scan public pages without a repository, enter a website address and choose **Scan website**. Claude Code reads the site once. See the summary in **Today** and suggestions in **Work**. Recurring checks and outreach stay off unless you choose automation. If you need to connect Claude Code, GritShip keeps the address in the open window while you finish setup.

Adding a live website URL to a repository enables monitoring. You can authorize automatic PR merges or direct pushes to the default branch separately in **Settings → Project automation**. Without a live URL, a direct push has no site check or automatic rollback. An older release setting with no record of consent waits for confirmation.

Closing the window keeps GritShip running. Turn off [Autopilot](https://www.gritship.com/docs/add-a-project#automation) to pause new automatic assignments in this project. Running jobs can finish. Choose **Stop jobs in this project** to interrupt them. The menu beside Autopilot also lets you pause automatic starts across all projects.

## Everyday work

- **Today** shows what needs a decision, what is running and why work is waiting. Check the time beside GitHub for the age of the last pull request report. Answer a question here to save a task comment for Helm’s next round.
- **Work** lists your tasks. Search by title, file or pull request. Open a task and follow its back link to return to the same list, filters and search. Closing a task leaves unpublished changes on this Mac.
- **Add task** needs just a title. **Add to board** saves it for assessment. Helm can assess it later with Autopilot on. In an ongoing repository project, **Start now** runs your unscheduled task once on your AI plan and leaves the change on your Mac for review. **Ready for Autopilot** lets agents schedule the work under the project’s sharing and release settings.
- **Review queue** shows proposed changes and drafts. **Fix and recheck** on scheduled work can push changes to GitHub when checks pass. **Push branch to GitHub** shares a branch. **Push and open pull request** also requests a PR. Check the recorded release and site evidence separately to see what reached users.
- **Ask** starts a conversation or finds a previous one. Confirm or dismiss a suggestion before it starts work, creates a task, adds a comment or saves instructions. The reply links to the resulting task. Use **Plan a feature** to discuss a proposal.
- **Mail** appears when you have mail or drafts. For **Delivery unknown**, check the recipient, subject and time in your provider’s sent mail or log. **Leave for later** keeps the draft on hold.
- **Settings** controls connections and automation. Find additional tools in **All screens** or press **⌘ K** to search.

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
