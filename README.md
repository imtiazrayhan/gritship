# GritShip

AI agents that look after your project and keep shipping it, on your own Mac.

[Download for Mac](https://github.com/imtiazrayhan/gritship/releases/latest) · [Build from source](#run-from-source) · [Website](https://www.gritship.com) · [Docs](https://www.gritship.com/docs) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

**Free and open source for Apple silicon Macs.** GritShip is in early development. You bring your own AI tool and plan. Adding a project starts a review that uses that plan.

Tried GritShip? [Tell us how your first run went](https://github.com/imtiazrayhan/gritship/issues/new?template=first-run.md). We’d like to know which tasks you kept or dismissed and why.

## What it is

**Resend is optional per project.** In Settings → Mail & services → Connect Resend, enter a new API key or choose one from App Preferences or another project. Keep the sender or edit it to use a different verified address. Each project has its own encrypted copy of the key, sender name and signature. Removing or replacing one copy leaves the others intact. Keys saved before this change stay in App Preferences until you remove them. Select a key explicitly in each project to resume sending. Gmail remains shared.

**Root-cause follow-up** runs inside Radar’s regular repository scan. After a verified fix merges or passes the release checks, Radar reads the regression test and looks for the same failure elsewhere. GritShip checks the test against Git and verifies the cited identifier and line in committed JavaScript or TypeScript. The original task shows the result and links to any new task. Each eligible scan investigates one fix and can file one related defect. Inconclusive searches stay pending.

**Regression prevention** runs by default for code defects that Radar identifies in the repository. Forge adds one standalone JavaScript or TypeScript test named `gritship-regression-<task number>.test.ts` or its test/spec equivalent. A named test pass on the fix, a clean original suite and an assertion failure with only the test added establish the evidence shown on the task. Later automatic releases check the saved Git blob and require a passing result for each protected test from earlier automatic releases and verified pull request merges. Protection survives clearing a local work folder. A missing test, changed content or inconclusive output sends the change to review. The extra runs use the existing sandbox and can add two test runs per fix. No account or service is required.

**Browser checks** run on the Mac without an integration. For a public HTTPS project or release page, Radar and scheduled Helm rounds check the landing page and up to one linked destination daily, retry incomplete checks after an hour and check again after a successful release. Radar shows the last two observations from `journey.json`. Use “Run without AI” or turn off “Check public pages” there. Turning it off clears the observations. Only fixed flags, counts and known routes can inform repository work. A narrow window tests layout, not a mobile device. Restricted requests can make a working page look empty.

GritShip is a Mac app that gives a project a small team of AI agents. The agents find their own work, do it, and report on a board. You steer them with comments.

- **The agents find their own work.** They read the product as it is now. Radar also gets the known security faults of its packages. New repositories have GitHub checks on for failed runs and Dependabot alerts. Radar also measures page speed when the project has a live URL. An agent of your own can also get the open issues, and the newest mails in your Gmail that name the product.
- **Autopilot starts on the first run.** Helm starts Radar, Beacon and Signal after the first successful scan. With a repository, Forge can change code and Beacon can edit content in that same round. They can push branches and open pull requests. Choose how far they can go in [Project automation](#project-automation). Standard autopilot keeps the original release and email settings.
- **The agents run on your Mac.** GritShip has no server of its own. Your code and keys go only where you already send them, such as your AI vendor and GitHub.
- **You bring your own AI.** GritShip starts the AI tools you already have installed and signed in to, such as Claude Code or Codex CLI. It never asks for that sign-in and never stores it.

The name: grit is staying power, and to ship is to release.

## Install

You need a Mac with Apple silicon and macOS 13 or newer, Git, and an AI tool installed and signed in. GritShip supports Claude Code, OpenAI’s Codex CLI and Google’s Antigravity CLI.

1. [Open the latest release](https://github.com/imtiazrayhan/gritship/releases/latest) and download the `.dmg` under **Assets**. No invitation is needed.
2. Open the disk image, drag GritShip to Applications and open it from there. GitHub releases from 0.11.1 onward are signed with Developer ID and notarized by Apple. For older downloads or a macOS warning, see [first launch](https://www.gritship.com/docs/download#open).
3. Start with a project you can experiment on. Adding a repository lets agents push changes and open pull requests. To review every release, choose **Choose by area** and leave **Release updates to main** unchecked.

### Update GritShip

**Upgrading from a version before 0.7.0?** [Replace the app manually once](https://www.gritship.com/docs/download#update). You can install future updates from inside GritShip.

Open **GritShip → Check for Updates…** or use the ship in the menu bar. The installed app also checks GitHub Releases on launch and every six hours. It downloads a newer version in the background and verifies the release signature and checksum before asking to install.

Choose **Update when idle** to hold new jobs until all projects finish their current work, including pushes and release checks. GritShip then restarts with each project's autopilot settings intact. When nothing is running, choose **Update now**. **Remind me later** lets work continue and cancels a queued restart.

**Did one update work, then the next check fail?** Versions through 0.14.0 can leave part of the previous app in the update folder. If the check keeps failing, [update manually](https://www.gritship.com/docs/download#manual-update). Replacing the app keeps your projects and settings.

If you run from source, update your checkout.

## Use Codex with a repository

1. Install Node.js and run `npm install -g @openai/codex` in Terminal. Run `codex login` and choose **Sign in with ChatGPT**. GritShip checks `codex login status` and skips API-key logins.
2. Restart GritShip. Open **AI tools**, press **Check again**, then **Use Codex**. This choice applies to every project on this Mac, including autopilot. Turn it off on the same screen.
3. Add a Git repository. Codex can read the project, answer chats, plan work and make changes. Claude Code or Gemini gets first choice for review when available. Website-only projects, Signal and Beacon’s web searches still need Claude Code.

Codex receives the request and the files it reads, including any GitHub or mail context you enabled for that agent. GritShip runs `codex exec` in a separate folder with the shell, web search and plugins disabled. A local Node.js helper gives it only the file tools for that job. GritShip counts tokens and runs locally. Once you opt in, it also asks the CLI which models and reasoning levels your account offers and whether it has a weekly limit. This check sends no project data and starts no AI job.

## How GritShip chooses a model

Open **AI tools** and expand **Show model routing** to see the default order for each job. GritShip uses the kind of job and the limits reported by the installed tools. The choice happens on your Mac and costs no model tokens.

| Work | Codex CLI | Claude Code | Antigravity |
| --- | --- | --- | --- |
| Beacon’s short search phrases | GPT-6 Luna | Haiku 5.5 | Gemini Helium Low |
| Project reading, chat and planning | Account default | Sonnet 5.6 | Gemini Neon Medium |
| Ordinary content drafts | GPT-6.1 Terra | Sonnet 5.6 | Gemini Neon Medium |
| Code, high-priority content, corrections and review | GPT-6.3 Astra | Opus 5.6 | Gemini Neon High |

Codex uses its account default when it cannot confirm the model and effort level for a job. If a light model returns an unusable list of phrases, GritShip can try one stronger model on that plan before moving on. Changes keep their checks and a separate review. GritShip asks a different tool to review whenever one is available.

At **70%** of a reported weekly limit, GritShip favors other ready plans for work they can do. At **85%**, autopilot leaves the rest of that plan to you. You can still start work yourself. If a tool reports no weekly usage, GritShip waits for a limit notice before moving it back.

For a routine first draft, Forge and Beacon can favor a model that has delivered more changes on its first try in this project. Each model needs at least five results for the same agent in the past 90 days. GritShip compares the newest 30 per model and requires a lead of at least 25 percentage points. Only enabled, available options below the conservation limit can move ahead. Urgent tasks, corrections, recovery and independent review keep their usual order.

## Run from source

Use Node.js 22.12 or newer. CI uses Node.js 24.

```sh
git clone https://github.com/imtiazrayhan/gritship.git
cd gritship
npm ci
npm run dev
```

To make a Mac installer, quit the development app and run `npm run dist`. The Mac needs the Xcode Command Line Tools to build the helper that exchanges the two app bundles. The `.dmg` appears in `dist/`. Local builds use an ad hoc signature and never go to Apple.

### Signing a GitHub release

The release workflow runs `npm run build` before `npm run dist:release`. It signs the app, helpers and disk image with Developer ID, submits the disk image to Apple for notarization and attaches the ticket. It checks the signatures, Gatekeeper and the first launch before publishing.

For maintainers, restrict the `mac-release` GitHub environment to version tags (`v*`). Store these as environment secrets and keep private keys out of the repository.

- `CSC_LINK` holds the Base64-encoded, password-protected Developer ID Application `.p12` with its private key. `CSC_KEY_PASSWORD` holds its export password.
- `APPLE_TEAM_ID` selects the signing team. `APPLE_ID` and `APPLE_APP_SPECIFIC_PASSWORD` authenticate [Apple notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow). Generate a dedicated app-specific password for this use.

After stapling, a separate job signs the final disk image name and SHA-256 digest with the Ed25519 key in the `GRITSHIP_UPDATE_SIGNING_KEY` Actions secret. It publishes the signature alongside the image as `.dmg.sig`. The matching public key is in `src/main/download.ts`. Existing installations need a signature they can verify before they can accept a new public key.

## How it starts

1. **Connect an AI.** Nothing else opens until one works.
2. **Add your project.** Give a GitHub repo link, pick a local git folder, or give a website link. For a private repo, git on your Mac must be signed in to GitHub. For a repo you can also enter its live website URL.
3. **Choose the automation level.** GritShip saves your choices before the first scan. The scan explains the product and recommends agents. The core agents start by default.
4. **Helm starts the first round.** Radar, Beacon and Signal look for work on your AI plan and keep running on their schedules. In a repository, Forge can take one eligible code task and Beacon one eligible content task per round, starting in this round. There is no daily task cap.
5. **Changes can ship automatically.** After checks and AI review, eligible changes can go to GitHub. Your release choice determines which ones reach the default branch. Existing projects keep their settings and any pending startup question.

To stop all of this for a project, turn "Autopilot" off on Overview or the screen of Helm, press "Stop all running jobs", or pause all autopilot from the menu bar. That button ends all the work that goes on in the project, and not only the program that runs: no other model takes the job, and a round of Helm starts nothing more. Radar, Beacon, Signal and Forge also have a switch each on Overview and on their own screens. When a tool reports that at least 85% of the weekly limit of an AI plan is used, Helm starts nothing by itself on that plan until the limit starts again, and what you start yourself still runs. Claude Code says that share only with a job, so after a start of GritShip it is not known until the first one. The other project screens unlock once the initial project scan finishes. [Add a project](https://www.gritship.com/docs/add-a-project) in the docs says what each agent does without a press.

## Project automation

Choose a mode in **Add a project**. You can change it later in **Settings → Project automation**.

- **Standard autopilot** is the default. A verified live URL enables automatic releases during setup. Without one, work stops at pull requests. To switch back, select **Standard autopilot** in Settings and click **Save automation**. Releases use the project’s saved auto-deploy setting. You send outreach yourself and daily social drafts stop. Connected accounts and existing drafts stay available.
- **Fully autonomous** authorizes all work areas and releases. Helm retries a failed first scan. If a change fails checks, it stays out of the release. Helm alternates new work with repairs, starting retries after 30 minutes and increasing the delay up to one day. The board shows **Retry scheduled**. After a confirmed rollback, the agent starts from the updated branch. GritShip blocks another release of the same failed file tree.
- **Choose by area** starts with everything unchecked. Select new features, bug fixes, security fixes, performance, onboarding, documentation, SEO, retention and growth separately. Unchecked and unclassified tasks wait for **Approve and run**. That approval applies to one task. Choose releases, social writing and sending outreach separately.

**Releases.** Explicit release permission lets eligible changes go to the default branch even without a live URL. In that case there is no live check or rollback. A successful push records a merge, without claiming a deployment. If the branch requires a PR, GritShip can route the tested commit through Sentinel. GitHub permissions, branch rules, checks, secret detection and owner holds still apply. Other work continues while one task waits.

**Outreach.** Select a connected Gmail or Resend account to authorize up to five new emails per project per day. Selecting Resend during setup gives this project its own encrypted copy. Disconnect it in the project’s **Mail & services**. With no sender, Signal saves drafts. Only new drafts from scheduled runs, including the first round, qualify for sending. Link swaps, existing drafts, manual runs and uncertain deliveries stay for review. Replacing a connection requires selecting it again.

Before a scheduled send, GritShip checks the address on the cited publisher page and the quoted passage on that page or a second page from the same site. A resource pitch or listing also needs a check showing the link is absent on the proposed page. These public HTTPS checks use static HTML and cannot confirm that a mailbox receives mail. Missing or uncertain publisher evidence leaves the draft for review. Editing clears the evidence. Signal uses recent dismissals and later link checks to guide the next search.

**Social media.** Helm writes one short post a day from the product description and audience. **Drafts** keeps the last 30 posts. Use **Write a post** for a manual draft or **Copy post** to publish it yourself.

Repository work needs a connected repository. Website-only projects can use research, outreach and social drafts. Agents run while the Mac and GritShip are running, subject to agent switches, quiet hours, available tools and plan limits. Tasks based on untrusted outside input still need approval.

## Switch projects

Click the project initial at the top of the sidebar and choose another project to open **Harbor**, its overview. A check mark shows the current project. You can also press `⌘K` and type a project name.

Choose **All projects** in the same menu to see how many items need your attention, how many tasks are open and which agents are working. The totals appear above the project list. Choose **Add project** to open the form below the list. It opens automatically for your first project.

## Review a project

- **Harbor** is the project overview. Open a teammate on the map or use **List** to include your custom agents. The animation starts paused when macOS Reduce Motion is on. The animation control leaves your agents running. Use **Autopilot** to change whether Helm starts new work.
- **Studio** puts pending tasks and Signal drafts in one queue. Choose a change to read comments, inspect files and checks, or compare captured screenshots when available. **Open task** takes you to the full task. Drafts use the same editing and sending controls as **Drafts**.
- **Progress** opens the reports below the map. Open **30-day plan** and expand **Objectives and weekly plan** to see Helm’s schedule.
- **Screens** lists project pages, teammates and settings. In **Tasks**, switch between **List** and **Board** without losing your search or filters.
- **Tasks** keeps search beside the list views. Choose **Filter** to narrow the list by priority, type or agent. The button shows the active filter even when the choices are closed.
- **Needs approval** marks a proposal that uses outside input. Select **Review** in Tasks or open the item from Overview. Check the details and choose **Approve and run Forge** for code or **Approve and run Beacon** for content. This starts one task immediately with the project’s current release settings. **Done** only closes a task.
- **Settings** opens on **Project**. Use **Agents** for recommendations after the first scan, **Metrics** for product outcomes and search, and **Mail & services** for email, GitHub and page speed.

## Work from Mailbox

Search the loaded Gmail and Resend conversations by sender or subject. **Needs reply** shows incoming messages waiting for you. **Waiting** shows where you answered last. Filter by **Outreach** or **Support**, mark a conversation done or snooze it for an hour, a day or a week. The blue dot marks unread mail. These choices stay on this Mac.

**Mailbox settings** lets you opt into background checks and Mac notifications. GritShip checks about every five minutes while running outside quiet hours. Reading and checking mail uses no AI.

Open a conversation and choose **Summarize** for a recap and suggested next step. Write your answer or choose **Draft reply** while the box is empty. Add instructions, preview a shorter, friendlier or more professional version, and add your account signature. Review the text and choose **Send answer** to send it. Unsent replies stay in memory until you close the window.

Each writing request uses one low-cost model. A summary shares the subject and excerpts of displayed mail. Drafts use up to four messages, the project name, description, audience, your instructions and **Approved facts for replies** from Mailbox settings. Use that field for public information such as pricing and answers from your docs. Rewrites also share your answer. The private product brief stays out. [How Mailbox handles your mail](site/docs/mail/index.html#answer)

Choose **Create task** to review and edit a report before adding it to the board, or **Link existing task**. Remove private details first. Agents can read the saved task, and you must approve work from mail. Choose **Notify when fixed** for an alert after a verified deployment. **Draft fix update** then helps you reply. Closing a task alone does not enable the update.

## Follow outreach in Signal

Before drafting, Signal checks who reads the page, what a contribution would add and whether email is an appropriate way to reach the editor or partner. It can return no drafts. **Why this person** explains the gap and who benefits. Manual and scheduled searches share a limit of **20 new drafts per project per day**, reset at midnight on your Mac.

Signal can suggest a relevant internal guide, example or tool even without Pulse. It also looks for **tool listings** in curated collections that accept suggestions by email. For a **contextual link swap**, the draft shows where each page could help the other’s readers. You decide whether to send it, even with automatic sending on. Signal never adds a link to your site.

With **Run every 6 hours** on, Helm schedules another search six hours after the last run if there’s room. Without an automatic sender, scheduled searches pause at 20 waiting drafts. **Run Signal now** lets you search manually until 40 drafts are waiting. Send or dismiss drafts to make room. With a sender, scheduled searches can continue past those queue limits, but [automatic outreach](#project-automation) stays capped at five new emails per project per day.

For a repository, set **Settings → Project → Live website URL** to let Signal find pages on that site even when auto-deploy is off. Without a usable public URL, Signal falls back to the GitHub repo. Existing drafts keep their original links. [How Signal checks proposed pages](site/docs/signal/index.html#checks)

In **Signal → Outreach results**, check for replies and review sent pitches, replies, reply rate, positive replies, backlinks, partnerships and bounces. Mailbox can match even a short reply when the service shows the original sent pitch. Open the conversation from **Drafts → Sent** or link a missed reply in Mailbox. Mark interest, a decline or a successful outcome. Signal uses aggregate results when looking for future opportunities. It tracks no opens or clicks.

Under **Follow-ups and do-not-contact list**, block an address across projects or change the seven-day wait. For a confirmed send, **Draft follow-up** checks the conversation and any tracked article before preparing one editable message. A reply, a bounce, a possible opt-out, a previous follow-up, an existing link or an inconclusive check stops it. Copy the draft into the original conversation in your mail app and mark **I followed up** after sending. GritShip never sends follow-ups. [How Signal checks replies](site/docs/signal/index.html#replies)

## Project types and publishing

The first scan suggests **Content and publishing**, **SaaS and web apps**, **E-commerce**, **Developer tools and libraries** or **Other or mixed**. Review its evidence in **Settings → Project**. You can override the suggestion and save, or return to **Automatic**. On an existing project, choose a type directly or use **Read again** to detect it. A new reading preserves the override and product brief but replaces the description and audience.

For a publishing repository, Helm prioritizes helping readers find answers when there’s no more urgent work. Radar checks reading paths and accuracy. Open **Beacon → Editorial calendar** to review up to four suggested weeks of work.

- **Refresh archive** reads the current local clone without spending AI usage. Search pages by title, path or file, inspect links in both directions and check overlapping routes. A Beacon scan refreshes the clone first. Generated pages and links can be missing. [Coverage and limits](site/docs/tasks/index.html#publishing)
- **Search changes** uses [Pulse](site/docs/services/index.html#opportunities) when connected. It compares page clicks and impressions across two complete weeks. Recent confirmed releases get time to settle. Earlier results help Beacon choose what to inspect. The calendar never schedules a release.
- **Research article sources** is off by default. In **Settings → Project**, enter a public topic and save. Claude Code can then search and read sources after a successful page check, including with automatic SEO. This replaces the usual topic search. GritShip checks that a short passage appears in the cited HTML. Review the claim and source before selecting **Approve and run Beacon**. Your existing release and outreach permissions still apply.

## Product brief

In a repository’s **Settings → Project**, expand **Product brief**. Record the core workflow, features, business model, customer friction, constraints and reasons for decisions. A scan can suggest facts with sources. Use a suggestion or write your own words, then save. Later scans refresh the suggestions and preserve saved facts. Clear a field and save to remove it.

The brief stays in the local profile and goes to your AI provider as context for Helm’s chats and board work, Radar, Forge and Beacon on the repository. It grants no permissions. GritShip omits it from web searches, custom agents and jobs based on incoming issues or mail. Leave out personal details and secrets.

Helm considers whether a task touches the saved workflow or pain points and how many other tasks depend on it. For repository work, the agents can also see a short history of relevant decisions, attempts and checked changes, with up to three filenames per change. These are hints to check against the current files. Beacon samples up to 12 page files to compare likely reader intent, existing answers and product claims. When search measurements are available, it considers how earlier edits performed.

## The agents

Helm leads the team. Projects with a GitHub repository can also turn on Sentinel.

| Agent | What it does |
| --- | --- |
| Helm | Helps you choose and plan features, decides which agent works next, and gives Forge code tasks and Beacon content tasks |
| Radar | Reads the product and the known security faults of its packages and, when enabled, its failed runs and Dependabot alerts on GitHub and the speed of its live page, and turns them into tasks |
| Forge | Edits code and tests for a task. GritShip runs the configured checks and follows the project’s review and release settings. |
| Beacon | Finds search improvements for pages that already exist, proposes pages that the product lacks, and writes or edits content for content tasks |
| Sentinel | Reviews open GitHub pull requests, sends findings back to Forge or Beacon and merges eligible changes under the project’s rules |
| Signal | Evaluates publishers, directories and partners before drafting. It can suggest a specific page or a contextual link swap. For internal pages, Signal checks for backlinks at draft time and on runs 7 and 28 days after sending |

For manual outreach in **Drafts**, choose **Send with Gmail** or **Send with Resend** to review the sender, recipient and subject in a dialog. Only **Send now** sends the email. Press **Do not send** or Escape to return to the draft.

You can also set up your own agents and connect the services they need. You give an agent a name and an assignment, and it adds tasks. Two services work, GitHub and Gmail. Others are not built yet.

## Chat with your team

[Team Chat](https://www.gritship.com/docs/chat) opens below the Harbor map. Ask a question and Helm picks the most relevant agent, including agents you’ve added. When a question spans several roles, up to three agents can reply in the same thread. Each sees the recent conversation and the replies before theirs.

Ask “What changed today?” for a recap of the board, recent activity and work in progress. In a repository, try “How many PRs merged today?” followed by “Which ones?” or “What about yesterday?” GritShip uses your Mac’s calendar and checks GitHub when the project’s GitHub service is on. If GitHub is unavailable, chat identifies any merges recorded on the board and explains the limits of that count. Simple PR counts and status checks can skip the AI entirely.

Type `@` to choose who answers a particular message. Try “@Beacon @Forge what would it take to launch a free speed checker?” For questions that need AI, automatic selection uses one short request, and each reply uses a separate job on your AI plan. Mentions skip the selection request. For a direct conversation, open the **Team Chat** menu and choose one agent. Existing direct chats stay with their original agent.

Open **Chats** to search this project’s messages by text or agent. Select a result to jump to the message. You can copy a reply or follow links to PRs, tasks and chats. To revisit a decision in another thread, ask “What did we decide about exports in previous chats?” or name a chat by number.

Only the first agent can act on a message. Put that agent first when mentioning several. You can ask it to run, start work on a task, add a task, comment or save a direction. Direct requests to add a task, comment or direction use your own words, including mentions.

## Plan a feature with Helm

In **Team Chat** or a direct chat with Helm, select **Plan a feature**. Ask “Should we build team invitations or advanced analytics first?” Helm can compare the options against your project and 30-day plan, question assumptions and suggest a small first version. Choose an option or ask for a proposal. In Team Chat you can also mention another agent for advice while planning.

Open **Review proposal** to see the reasoning, scope, success criteria and up to five tasks. Ask for changes in the chat, decline the draft or approve the latest version. Only approval adds the proposed tasks. In a repository, multiple tasks form an ordered initiative. Helm can assign eligible work on a later round under your Autopilot settings.

Open **Helm → Feature decisions** to revisit decisions, discussions and tasks. Helm receives the ten most recent decisions in future chats. Start a new chat for direct commands.

## How Helm finds work

Open **Overview → What’s next** while the team is idle. It shows when Radar is due, why a worker is waiting, the latest saved Sentinel decision and which pull requests or questions need attention. For example, a project can have five ready content tasks while **Take content tasks from Helm** is off on Beacon’s screen.

When Helm retries a stalled local task, it asks the agent to use the earlier diagnosis and try a different approach. It prefers another available coding model. If both attempts produce no change or the same check still fails the same way, Helm posts one **Question for you** on the task. Reply there with the missing information or decision. Helm can resume eligible work after it reads your reply. Other tasks can continue while the question is open.

With **Find work automatically** on and at least one repository worker taking tasks, Helm schedules Radar by the work those agents can start. Open PRs, pending decisions, blocked steps and tasks for a disabled worker don’t fill that queue.

| Ready tasks | Time until Radar is due |
| --- | --- |
| 0 | 1 hour |
| 1–2 | 3 hours |
| 3–5 | 6 hours |
| 6 or more | 24 hours |

After two, three or four consecutive scans find no ready work, the minimum wait increases to 3, 6 or 24 hours respectively. Finding ready work resets that delay. Projects without an active repository worker keep the previous schedule of 6 hours with fewer than five open tasks and 24 hours otherwise. Helm checks at its next round and respects quiet hours, weekly plan limits and a full board. More frequent scans can use more of your AI plan.

Radar starts with an area from the 30-day plan, then rotates through Product, Engineering, Growth, Conversion, Retention and Maintenance. Each area asks a different question about the same product, so a new scan can be useful even without a new commit. An investigation can return no tasks.

### Check the results

Open **Helm → Agent performance** after the first task or decision. See how many checked changes reached the default branch by merged PR or direct push. A site that answers without identifying the deployed revision leaves the deployment unconfirmed. A passing browser workflow, reproduced regression test or live script supplies separate evidence about behavior.

**Results and owner involvement** tracks first checks, verified completions, repeated failures, rollbacks and owner comments. A verified completion needs passing checks and a merge, an unmonitored push without a live URL, or a confirmed deployment with any required live script passing. Automatic closures count as done. First-check history starts with new drafts.

**Outreach** counts sent, pending and dismissed drafts together. Review recorded replies, positive replies, bounces, backlinks and partnerships in the results. **Product follow-ups** links each observation to its task and shows the baseline and later reading. Pending readings stay out of the improvement rate. Configure product measurements in **Settings → Metrics**.

**AI usage and model selection** compares reported tokens for all project jobs, including cached input, with verified completions over the same seven local calendar days. Missing usage can make the estimate low. The model table counts a clean result when the original draft passed and landed without a correction or rollback. Open work awaiting delivery can remain unscored.

A task shows its objective and verification guidance. For a linked product measurement with a baseline, the task shows the observation window or the later reading. The panel distinguishes those observations from experiment wins. A metric or a backlink can change for other reasons.

## Coordinate work across agents

### Agent notes

Open **Activity** to see notes between agents. Filter by the sender or recipient, or search the text. For example, Forge might tell Beacon that the export now includes refunds. On its next eligible run, Beacon decides whether that affects its work. It can verify the change and propose a documentation task, or skip the note. **Used** and **Skipped** reflect the recipient’s report. **Delivered** means it received the note without reporting a choice.

Notes never start a run, create a task on their own or grant approval. Helm reads them when it already has board work for you. Forge and Beacon can use them on the first edit of an assigned task. Reviews, corrections, chat and jobs with outside input such as mail or public issues stay separate. Signal and website-only projects exchange predefined topics to keep private text out of web searches.

Each eligible job can leave one note of up to 280 characters. GritShip keeps up to five pending notes per recipient. Unread notes expire after 30 days. The project’s `agent-notes.json` holds up to 100 notes on your Mac. Like the rest of a job’s context, incoming notes go to the AI tool handling that job.

### Initiatives

Helm can start an initiative as part of a Radar scan. Radar proposes an ordered set of new tasks with evidence and a shared, testable goal. Helm links the steps only if each one fits an enabled worker. For example, Forge might repair a broken signup flow before Beacon updates the instructions. When priorities match, a check repair or a verified initiative’s next step comes first. After the final step reaches the main branch, Radar checks up to three completed initiatives per repository scan. The task shows the assessment and its evidence. Queued and inconclusive checks carry over to the next scan. Changing the steps, requirements or delivered revisions invalidates the earlier assessment.

Open the first of two or more unstarted tasks in a repository and choose **Start an initiative**. Name the initiative, write acceptance criteria shared by the steps, and add each task in order. For example, Forge can implement a new search filter before Beacon updates the guide. A task with outside input can’t join. Up to ten tasks can share one initiative, and the first task can unlink them later.

Helm and manual starts wait for every earlier step to pass its checks and have a confirmed deployment, a merged pull request or an explicitly authorized push without a live check. Closing a task by hand does not establish either. Each agent and reviewer gets the shared criteria and a handoff with the previous step’s title and changed filenames. A task’s existing permissions still apply. The task page links to every step and shows which one is holding up the rest.

## Approved resources for Forge

For a code task or correction, Forge can request up to three resources by ID. GritShip supplies them in the task’s isolated checkout before checks. The built-in `jetbrains-mono` bundle includes six variable WOFF2 subsets, local CSS and the [font license](https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt). For example, you can ask Forge to replace a build-time Google Fonts request with the local bundle. Tasks from outside sources cannot request downloads.

To approve more resources for one project, create `~/.gritship/projects/<project>/resources.json` beside `board.json`. The file is optional. Only approve public URLs and versions you trust. Obtain the SHA-256 values for the exact file and license notice from a trusted source. For npm use the exact release’s `dist.integrity` and license. Replace the placeholder hashes before use.

```json
{
  "assets": [
    {
      "file": "logo.png",
      "url": "https://cdn.example.com/logo.png",
      "sha256": "<64 lowercase hex digits>",
      "license": "MIT",
      "noticeUrl": "https://cdn.example.com/LICENSE.txt",
      "noticeSha256": "<64 lowercase hex digits>"
    }
  ],
  "packages": [
    {
      "name": "picocolors",
      "version": "1.1.1",
      "license": "ISC",
      "integrity": "<exact dist.integrity value including the sha512- prefix>",
      "dev": true
    }
  ]
}
```

Use a lowercase filename ending in `.woff2`, `.png`, `.jpg`, `.webp` or `.data.json`. GritShip checks the format and digest and includes the verified license notice. It recognizes OFL-1.1, MIT, Apache-2.0, CC0-1.0 and CC-BY-4.0 notices. Files are limited to 4 MB and notices to 128 KB. The app rejects redirects, local addresses, credentials and query strings. Forge sees filenames and package IDs. The app keeps the source URLs out of the request.

Package additions support standalone npm projects with a version 3 `package-lock.json`. GritShip resolves the requested versions in a temporary folder through the npm registry gate, verifies the integrity and installed package metadata, and runs no install scripts. Each new package in the resolved tree must be explicitly requested and approved. Existing resolutions stay intact. Use MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, OFL-1.1 or 0BSD. The project’s regular checks and release holds for new packages and binary files still apply.

## Pull requests and Sentinel

Open **Pull requests** in a repository project. Sign in to the GitHub CLI with `gh auth login` and enable GitHub under **Settings → Mail & services**. Sentinel starts **Off** on standard autopilot. An explicit release grant enables autonomous PR fallback unless you have chosen a Sentinel mode. When enabled, it sends PR text and the diff to your AI tool for review. For verified GritShip PRs it can also include up to four short excerpts from committed files (8,000 characters total). The reviewer has no file or shell tools. It lists open PRs from GritShip, people and bots, including forks. Drafts wait until they’re ready.

| Mode | Who can act |
| --- | --- |
| Review only | Sentinel gives findings in the app. You handle the PR on GitHub. |
| Assisted | You can merge a reviewed commit or send findings back to Forge or Beacon on eligible tasks. |
| Autonomous | Sentinel can recheck, update or correct eligible PRs and merge up to three per batch. Outside contributions and sensitive changes still need your decision. |

**Require pull requests** is a separate switch. It prevents direct releases to the default branch and asks GritShip to open a PR even when you push a task branch from the app. Enable it with **Assisted** to review each merge yourself. Turning on Sentinel alone leaves the existing release path in place.

**Refresh & review** checks GitHub without writing there. Each pass reviews up to three new or changed PRs. Use **Hold** to pause a PR, **Resume** to continue, and **History** to see earlier findings.

**Corrections and merges have separate permissions.** With Autonomous mode on, an enabled Forge or Beacon can fix its own eligible PR even when auto-deploy is off. Sentinel checks the original worker’s activity against the task, PR number and timing. GitHub must still show the exact pushed commit on the expected branch and target.

In **Pull requests**, choose **Autonomous** to see **Repair PRs that need my review**. It starts off for each project. Turn it on to let Forge or Beacon push a tested fix to its own PR when Sentinel flags a sensitive change or an uncertain review. By default you still decide whether to merge. Turning the switch off withdraws permission for pending automatic repairs of these PRs. Holds, drafts, requested changes and project approval rules still apply.

With that permission, Sentinel can recover an older worker PR after its Activity entry expires. It checks Helm’s assignment, the clone’s repository, task branch, saved push, original base and independently reviewed Git tree. A corrected push keeps its PR number across restarts. If an older correction lacks that number, Sentinel also checks the previous push and GitHub confirmation of the replacement. Sentinel can verify a previous push even after a later correction failed in a temporary copy. It checks the original commit and its parent, then requires fresh checks and review when the default branch changes. Conflicting records, outside tasks and missing proof keep the branch under your control.

With both **Require pull requests** and **Repair PRs that need my review** on, you can also enable **Finish low-risk repairs**. It starts off. Sentinel can then merge a repaired worker PR if the entire change fits in one existing file and at most 80 changed lines. It can add assertions to a JavaScript or TypeScript test or edit plain text in `README.md` or a Markdown file under `docs/`. It verifies the Git files, the reviewed tree and the checks for the exact PR and base. Tests, CI, an independent review, a clean Sentinel review, auto-deploy, a responding live URL and required GitHub approvals still apply. With this limited setting, separately opened PRs still need your approval. Leaving Autonomous mode or turning off either prerequisite clears this permission.

Under the limited setting, a test setup repair can replace lines only in the test file named by a failure on the current default branch. It must add an assertion and preserve the original cases and assertions. Sentinel checks the actual patch and asks the reviewer to confirm that coverage is intact.

Under **Automatic repair merges**, choose **All verified GritShip repairs** to include larger repairs, changes across files and separately opened PRs that match saved GritShip work. Existing projects keep the one-file limit until you choose this option. Sentinel matches the entire PR to the reviewed repair. It verifies approved assets and license notices byte for byte and checks any test addition it published separately. It runs project checks in isolation and asks an independent reviewer to confirm each acceptance criterion and any affected test coverage. It checks permissions and GitHub again before merging. Missing proof, sensitive changes, unresolved findings, explicit PR holds and required approvals still stop the merge.

With this setting, Sentinel can replace an incomplete local review with a review of the full change. For a shared failure on the current default branch, it can also verify a Vitest worker limit or extra build prerequisites on an existing Turbo task. It compares the original and proposed settings, reruns the checks including tests and asks a fresh reviewer to account for every original case, assertion and prerequisite. Changes to test selection, a replacement task or any unresolved hold still need your review.

Choose **Allow local checks when CI is unavailable** to extend automatic merging for verified GritShip work in this project. This option starts off. Sentinel can use it when GitHub reports no checks or confirms that billing stopped every unsuccessful optional GitHub Actions job before it ran a step. Local tests and the other project checks must pass on the proposed merge, and an independent reviewer must clear it. Sentinel reads GitHub again before merging. A pending job, a real failure, a missing required check or an outstanding approval still blocks the merge.

If the target branch advances, Sentinel builds the proposed merge locally. For a clean merge commit, Sentinel compares the changed paths, file modes and exact file contents before and after each edit with the original patch. An upstream edit to the same file can stop verification even when Git reports no conflict. Sentinel can use checks and an independent review it just completed on that exact merge in the same pass. For a defect, the reviewer also sees when a test failed on the original code and the identical test passed on the proposed merge. Sentinel checks the PR and permissions again before merging.

An interrupted preview or a temporary review failure gets another try after 30 minutes. Repeated interruptions double the delay up to one day. Sentinel keeps those retries in the work queue. A choice about product behavior or access comes to you before the worker continues.

Put each requirement on its own line under **Done when**. The second reader and Sentinel assess each condition on a linked task and give evidence. Failed or uncertain conditions need attention before automatic delivery. Review conclusions appear separately from executed checks.

**Verification** runs in the project sandbox. Forge and Beacon run supported named tests from the task on a draft and its corrections. Sentinel can collect missing checks on the proposed merge and ask the reviewer to reconsider with the results. If the task names a Vitest file with `npm test -- test/site.test.ts` or an exact pnpm workspace with `pnpm --filter @team/web test`, Sentinel can run up to two such tests. It constructs the arguments itself. It never runs arbitrary instructions from a PR or review. A focused pass leaves any full-suite failure in place. A change to the head or base invalidates that evidence.

Only offline project checks set `GRITSHIP_ISOLATED_CHECK=1`. This lets a test identify the environment where package install scripts were disabled. A substitute for a missing runtime must still catch the original defect. The real test stays required wherever the runtime is available and outside this environment.

During a repair, Forge or Beacon can ask GritShip for up to two diagnostic runs. It can inspect the Git diff summary, check for conflict markers or whitespace errors, run a project check or try a focused test. Checks run on a disposable copy of the current edits. The worker gets a short result with secrets masked and can adjust the draft. Only the supported commands are available. The final checks and independent review still run.

With autopilot on, Sentinel checks GitHub every five minutes, even during a long Helm round. When a batch makes progress and more work is ready, Sentinel waits ten seconds and requests another turn. It shares the team's job limit, observes quiet hours and AI usage limits, and pauses when the Mac needs a break. Empty or blocked queues wait for the regular check. If you rely on automatic release fallback without choosing a Sentinel mode, a routed PR must be open first.

Open **Pull requests** to see the current operation. Filter by **Sentinel can continue**, **Needs you** or **Waiting**. The counts reflect the next step. A PR waiting for review can still need your decision later.

Open **Activity** and choose **Sentinel** to see what it’s doing now and its recent PR history. Search by PR number (for example, `#42`) or by a word such as `recheck`. Select a row to open **Pull requests**. The project list counts Sentinel as working while it checks a repository.

Sentinel prioritizes shared repairs, changes ready to land and eligible corrections. A repair blocking two or more tasks gets the next turn once its retry is due. When a shared check is known to fail on the current base, Sentinel waits for fresh evidence before automatically repeating that full check on affected PRs. It can still collect focused test results.

In a busy queue, Sentinel reviews clean managed PRs before unrelated conflicts. It can recheck, review and merge eligible work in the same pass while the head, base and permissions still match. Within a priority group it gives unreviewed changes a turn when the base keeps moving. After each merge it refreshes GitHub and checks the new base before continuing. If GitHub still shows the old state or another push landed, the batch stops. If GitHub briefly shows the old commit after a repair push, Sentinel reads it again without repeating the push.

When GitHub reports that billing stopped checks from starting, **Pull requests** shows the number of affected PRs. Check the repository owner’s payment status and Actions spending limit. Jobs that ran and failed still need investigation.

With GitHub and Autonomous mode on, **more than 10 open worker PRs** pause routine Forge and Beacon assignments until **fewer than five** remain. Helm counts task branches between checks and excludes outside PRs, drafts and explicit holds when it checks GitHub. The pause survives a restart. Below that threshold, the usual delay of one hour per five open worker PRs applies from the newest one. **Overview** shows the wait. Repairs, corrections, interrupted work, priority 1 tasks, your tasks and explicit Helm check-ins can continue.

While a worker repairs a PR, GritShip keeps the published revision separate from its local work. If a check stops the repair, the published revision stays blocked and other PRs can get a turn. A retry checks for local edits and verifies the PR again before pushing. After an interrupted push, Sentinel looks for the exact replacement commit on the original PR. A branch name alone cannot restore a missing record.

**Overview**, **Studio** and the menu bar leave queued Sentinel actions out of the decision count. When several verified PRs depend on the same failing checks, the summaries can group them under a visible repair. Each PR still needs its own checks, review and any required approval. You can see individual changes in **Tasks** and **Pull requests**.

On an eligible PR, the original worker can address review findings, failed CI, missing regression tests or a conflict where both branches edited or added the same regular text file. The worker edits an isolated copy, reruns the required checks and gets a second reading. If the worker reports unfinished findings or Git reports leftover conflict markers or whitespace errors, the worker gets one more pass in the same copy. If findings remain, the worker records them on the task and discards the draft. A new commit needs fresh Sentinel review and passing CI. Standard and custom projects normally allow two corrections per PR. With repairs for review enabled, an incomplete second correction can get one more attempt after 30 minutes. The worker tries a different model first when one is available. If a local correction used up its attempts while a shared check was failing, Sentinel can try it once more after every affected check passes on the current base or its repair lands. Fully autonomous projects keep retrying eligible corrections with a delay. Conflicts involving binary files, renames or deletions need manual review.

GritShip checks the PR again before merging and sends GitHub the reviewed head commit. It requires a complete text diff of up to 60,000 characters, passing CI or the local verification described above, a clean merge into the default branch, required GitHub approvals and no unresolved Sentinel findings. It never submits a GitHub approval. The reviewer reads the diff without running code from the PR.

Automatic merges require release permission, an enabled worker and no live test script. Standard autopilot also requires **Require pull requests** and a verified URL. When you supply a live page, it must answer before the merge. Older worker PRs also need passing checks on the proposed merge and a new Sentinel review of that result. A matching merge closes the task. With auto-deploy on, Sentinel can confirm the latest merge for up to a day if the site reports its commit in `X-GritShip-Commit`. PR merges have no automatic rollback.

### When one failure blocks several PRs

When a supported check fails on a proposed merge, Sentinel runs that check on the unchanged default branch at the same commit. If it passes there, Sentinel can send the PR back to its worker. If both runs fail, Autonomous Sentinel with Forge enabled opens or reuses one shared repair task for that check. A change to the default branch invalidates the comparison.

Sometimes two scripts fail in the same workspace step. For example, a test run may first build a package that cannot download a font. When the failed package, step, specific error and base commit all match, Helm assigns the build repair first and pauses duplicate work. Overview counts each affected task once. Both checks must pass independently when the base changes.

With **Repair PRs that need my review** enabled, Sentinel can recognize a separately opened, single-commit PR that matches a locally checked repair on the same base. For approved binary assets it verifies the complete bundle and license against their saved SHA-256 checksums and Git blobs. It still reviews every text change. Each waiting PR gets its own checks once the fix lands and the default branch passes.

If Sentinel finds a test gap on that verified asset repair, Forge can add assertions to one existing test file changed by the repair. If the first draft fails a check, Forge can use the error to correct it once. The full checks must pass, including tests, and a fresh review must clear the findings. By default, use **Review tested fix** in **Pull requests** to inspect and publish it.

With **Require pull requests** and **Finish low-risk repairs** also on, Sentinel can publish up to 80 added lines of test coverage automatically. It verifies the saved work, branch, permissions and tested patch again. A changed PR or base invalidates the proposal. If publication is uncertain, Sentinel leaves the next attempt to you. Publishing adds one commit and triggers a fresh review. For later reviews, Sentinel verifies the original commit, the approved files and license, and the test changes again. This cannot trigger a second push. The merge stays manual unless you select the broader repair permission and the complete PR passes verification.

If the failing test file first appeared on the default branch after an existing repair, Sentinel can give Forge a new priority 1 task. It keeps the earlier task and PR intact and tracks the shared failure on the new task.

Helm counts failures from both worker checks and proposed merges. A ready repair blocking two or more tasks gets Forge’s turn ahead of routine PR corrections. When the default branch moves, Autonomous Sentinel checks for a shared fix first. Once the shared checks recover, it tests each eligible proposed merge and requests a fresh review. It can then correct or merge that PR before an unrelated merge changes the base again. Required approvals and retry limits stay in place.

When a check fails on the unchanged base for two or more open tasks, **Overview** links them to one repair. Open the repair to see the affected tasks. Outside fully autonomous mode, Helm gives a new repair priority for up to six hours after the latest failure. During that time Radar scans are at least six hours apart. Priority 1 tasks, repairs, your own tasks and manual starts can continue. Routine work resumes as soon as the repair is blocked, needs your input, finishes checks or waits on a PR.

With Forge enabled, Helm can recheck one affected script per scheduled round in a sandbox on the latest default branch. This uses no AI. The repair shows the result, time and tested commit. A passing check can retire an obsolete repair even if Forge made a local draft that passed its checks. Helm keeps the draft and its holds. Unanswered questions, new owner instructions and published changes stay open.

If the check already passes, Sentinel leaves the repair PR for you to decide whether to close. It stops counting that PR toward the backlog pause. When the default branch moves, Sentinel can request a new check for outstanding work. Each affected PR still needs its own checks on the proposed merge.

If the script still fails and Helm’s first repair attempt produced no change, Helm can try again within the project’s permitted areas. This applies to **Standard autopilot** and **Choose by area** too. Forge looks for ways to build offline using existing resources while preserving the checks. Helm normally waits six hours after a failed default branch check and 30 minutes after an inconclusive check. When Sentinel sees a new default branch commit, Helm can test it sooner, even if a blocked repair is waiting for your answer.

After the repair passes that check and merges or has a confirmed deployment, open **Pull requests** to see what still needs attention. In **Assisted**, choose **Recheck proposed merge** to test an eligible PR against the current base in a local copy. A passing run clears only the matching check hold. If the branch is behind, **Update branch** reapplies the change to that base, runs checks and gets a second reading before pushing to the task branch. This counts as a correction attempt. The new commit needs a fresh Sentinel review, passing CI and any required GitHub approvals.

Sentinel tries a local recheck once per revision and check result. Fully autonomous projects retry eligible failed checks after a delay. A verified repair, a change to the default branch or a newer passing check on that exact base can trigger a new preview. If GitHub permits a clean merge commit on a branch that has fallen behind, Sentinel can proceed without updating that branch only after verifying the files, modes and contents changed by the patch are identical, testing the proposed merge and reviewing it on the new base. GitHub requirements still apply.

For a missing regression result, Sentinel can verify the new test on the proposed merge, run the unmodified base suite, then add just that test to the base and confirm an assertion fails. GritShip can check the exact file separately for simple Node commands such as `node --test scripts/*.test.mjs scripts/guides/*.test.mjs`. If the project has no test script, GritShip can run an existing suite of `scripts/*.test.mjs` files that import `node:test` in the sandbox. A passing project suite alone cannot clear a regression hold. Other holds remain in place. Browser workflows need separate verification. If the same missing regression evidence blocks two worker attempts, Helm asks for guidance on the task.

## How a change reaches your live site

GritShip verifies the public live page you provide when adding a repository. On standard autopilot a successful check enables releases. In the other modes your explicit release choice applies. You can turn **Auto-deploy to main** off or on later. Only changes that pass all release checks and need no owner review can reach the main branch automatically.

Direct releases with a live URL follow four steps when **Require pull requests** is off.

1. The project's own checks run in a sandbox.
2. A second AI model reads the change. With one AI tool, that tool reads its own change again, and the task says so.
3. The live site is tested after the release.
4. A release that fails that test is undone automatically.

**Check a browser workflow before release.** In Forge, open **Auto-deploy to main** and save a workflow for your static build. For example, if your search field has the ID `search`, the button has the ID `find` and the result has `data-testid="result"`, try this.

```text
open /
fill #search sample
click #find
expect @result Example
```

Use one local page, up to ten lines, unique IDs (`#`) or test IDs (`@`), and a final `expect` for visibility or exact text. The synthetic inputs `sample`, `name` and `email` type “Example”, “Test Person” and “test@example.invalid”. Leave out private data. The isolated browser starts with clean storage, has no network access and stays on that page. A missing static build, a failure or a changed workflow holds automatic deployment for review. A branch and pull request can still be made. The task shows the result when you run checks. Clear and save to remove the workflow.

**Confirm the deployment.** Configure the live HTTPS page to return `X-GritShip-Commit` with the full 40- or 64-character Git ID of the build serving the response. Use its final origin. A successful HTTP response checks availability. Only a matching revision confirms the build for automatic PostHog experiments, including previously saved tasks. The host supplies this evidence. Use an owner-selected live test to check the behavior itself. A different reported build skips the script and needs review. If the header is absent the usual live script and rollback rules still apply.

For up to a day Helm can confirm a delayed deployment during scheduled rounds while auto-deploy is on, for the latest release without a live script. Restarting an interrupted watch never repeats a push, script or undo. Review an interrupted script yourself.

## Where it stands

- The engine behind GritShip already runs several live sites from one Mac.
- The app around that engine has a sidebar and one screen for each thing, plus a `⌘K` Command Palette, which finds a screen, an agent or a task by its words or its number, and native macOS shortcuts (`⌘,`, `⌘N`, `⌘1–5`). "AI tools" finds Claude Code, Codex CLI and Google's Antigravity tool (agy) on your Mac, checks again when you come back to its window while none is ready, shows recent local AI token usage (`usage.json`), shows weekly limits where the tools report them, and says whether each tool is ready for work. The panel "Left to set up on this Mac" there names what else is missing for the work in a repo, such as git without a name, no sign-in of `gh`, no Node.js, or a full disk, with the command that helps. While less than 2 GB is free, GritShip begins no clone, no work on a task and no check. GritShip reopens your last project on launch. It keeps projects in `~/.gritship/projects`. You can remove a project in Settings. After adding a project, GritShip goes on without a press: an AI reads the project, says what it understood, and suggests which agents fit. Then Helm starts the core agents, including code and content work for repositories. Overview shows the agent chat, progress, a unified "Waiting for you" inbox (PRs, questions, page proposals, high-priority tasks, and outreach drafts), a button that stops all running jobs of the project, and inline autopilot toggles for each agent. While an agent works, Overview and the screen of that agent say what its AI tool does at that moment, such as "Forge reads `src/app.ts`." or "Radar searches the files."; GritShip takes that from what the tool prints and keeps it in no file. The screens of an agent and of a task have a clock that says how long the job goes on. When the first reading fails, no agent starts, and Overview has a button to scan the project again. The sidebar leads to Overview, Tasks (with instant search, priority/agent filters, inline close, direct task editing, and immediate Helm check-in), Changes (with clickable PR links, Reveal in Finder, Open folder, Copy branch, and a note with which Forge or Beacon revises its change, also at one line), Drafts (with inline subject/body editing, copy, and default email signature), Mailbox, Activity (with a search), Chats, a screen for each agent, and project Settings (unified Live Website URL, GitHub, Gmail, Page speed, Release, and project removal). Global App Preferences hold mail connections, default email signature, macOS desktop notifications (on until you switch them off), and AI tools. In the folder of the project, GritShip keeps a log of what the agents did, the newest 100 entries of each agent. So you also see their past runs. The first agent is Radar: it runs when Helm starts it or when you press its button, looks at the product as it is now, and adds tasks to a list. For a project with a repo, GritShip first asks the package registry which packages of the lockfile have a known security fault, and Radar gets that list too. The names and the versions of those packages go to the registry for this. With GitHub on for a project, `gh` also reads the failed runs of GitHub Actions on the main branch and the open Dependabot alerts, and Radar gets both. With page speed on, GritShip loads the live page once before a run of Radar, in a window that never shows, and Radar gets the numbers: how long the load took, how much the page moved, how many requests it made, how many bytes came, and what is wrong with its pictures and files. They are the numbers of one load on your Mac, and not what your visitors get. For a repository, Page speed and Release share the Live Website URL you enter when adding the project or later in Settings. You can edit tasks directly, close a task as done or dismissed, write a comment under it (and trigger Helm immediately), and add tasks of your own. Helm, the agent that leads the others, has its first version. It reads what you wrote, does on the board what you asked for (a new priority, a task closed or opened again, better words, a split), and answers under the task. While it is on for a project, it looks every 5 minutes while GritShip runs, also with its window closed. It works for two projects at a time. It does not look while the Mac sleeps, and it waits while the Mac is hot, on battery with 20 percent or less, or out of memory. You can set quiet hours for a project, in which Helm starts nothing by itself. Radar, Beacon, Signal and Forge have a switch each for what Helm starts. With Radar on, Helm [schedules scans according to ready work](#how-helm-finds-work). For a project with a repo and without page speed, Helm leaves a run out when Radar would get the same as at its last run, and has it run anyway after three days. With Forge on, Helm assigns the most important task Forge can handle alone, one per round. It gives each task once, with retries when no AI could do the work. An eligible PR can also get a correction through Sentinel. On standard autopilot, Helm runs Beacon weekly and can run Signal every six hours while fewer than 20 drafts wait for you. When a run that Helm started fails, Helm starts it again after 30 minutes, and it makes 3 tries in all before the run counts. When an agent fails three times in a row with the same fault, Helm starts it no more, and its screen quotes the fault. Helm goes on after you had the agent work and that went well, or when you turn its switch on again. When a quit cut off the work on a change that was not pushed, Helm has the agent go on from that change once, after the next start. Forge, the agent that changes code, has its first version too. On a task that it could do alone you press its button, or Helm gives it the task: an AI changes the code in a folder and on a branch of its own, and the screen lists each file that changed. GritShip then runs the checks of the project (`lint`, `typecheck`, `test` and `build` of its `package.json`) on a copy of the change. The lockfile says what installs the packages: npm, pnpm, yarn or bun. With pnpm, yarn and bun, the checks were tried on small projects only. They run shut in by the sandbox of the Mac: they cannot read your home folder, and they reach no other computer. A test can start a server on a free port of the Mac and call it. One thing they can still do is ask macOS to switch a background service off or on, and the task warns you when that happened. When a check fails, GritShip first runs that one check on the repo without the change. A check that fails there too says nothing about the change: it is set aside, the change goes on to its pull request, which names that check, and GritShip adds one task to repair the check, which Forge can take like any other. When a check fails because of the change, the AI gets what the check printed and corrects its change. It stops after two corrections in a row that bring the checks no further, after five in all, or after 90 minutes of work on the task, and when a failure comes back that an earlier correction got past. When the AI says that it cannot correct the change, the checks run once more, for a test that fails only now and then. A change that a check still fails because of waits for you, with the button "Have Forge correct it": Forge then goes on with that change. A second AI model then reads the change, what it finds goes back to the first one once, and the corrected change is read too. GritShip also looks at what the change does, without an AI. Some changes stay on your Mac until you looked at them, such as one that changes `.github` or a script of `package.json`. Others get their pull request and are not released by themselves, such as one that brings in a new package, takes a test away or changes the database. The task lists what to look at first. A change that holds a key is not pushed at all, and the task names the file and the line. A change that passes all of this is committed under your name in git, and the branch of the task is pushed to GitHub. GritShip then makes the pull request with `gh`, the command-line tool of GitHub, and with the sign-in that `gh` has on your Mac. When it cannot, the task says why, and a button opens the page of GitHub where you make it. When the build of a project writes a website as HTML files, the task shows the pages that a change alters, before and after it. When the host of the website, such as Vercel, builds a preview of the branch, the task has a button that opens it. Every 5 minutes GritShip has `gh` look what became of the pull request: when you merged it, the task closes as done. For other changes, you decide when to push and make the pull request yourself unless you enable **Require pull requests**. With auto-deploy on and PR routing off, GritShip can push an eligible change to the main branch after all release checks pass. It watches the live page for 10 minutes and undoes a release after which the page stops answering. When GritShip was closed during those 10 minutes, it looks at the page for 10 more when it starts again and says on the task what the page did. It undoes nothing then. You can also name a script of `package.json` that tests the live site after that. When the script fails, GritShip undoes the release too. Beacon, the agent that helps the product to be found, has its first version as well. You press its button, or Helm starts it, and an AI looks for search improvements to pages that already exist: titles and descriptions, headings, links between your pages, structured data, the sitemap and the robots file. What it finds is added to the same list of tasks. Before that check, GritShip asks the live site for its robots file, its sitemap and a few of its pages, without an AI, and gives Beacon the faults that it found there. The check itself looks nothing up outside the product and proposes no new page. After it, the same run looks for pages that the product lacks, which is keyword research without a paid tool. An AI names at most 5 short phrases for what the product does. GritShip asks the autocomplete of Google what people type after each, and the one of DuckDuckGo when Google gives no answer. At most 25 phrases are completed in a run, without a key. Then Claude Code, with a tool that searches the web and no other, looks at what a search shows for the phrases, and proposes at most 3 pages. That job gets no file and nothing of the repo. No source here says how many people search for a phrase, and Beacon is told never to name such a number. Proposals based on web research wait for approval. With automatic SEO, Beacon can write new pages grounded in the product repository. While 3 such pages are open, and where Claude Code is not ready, a run is the check alone. Beacon also handles all content-creation tasks (new pages, posts, docs, and page copy) on its own branch and worktree independently of Forge, so Beacon can work on a content task while Forge works on code. With Helm and both Beacon switches on, Helm also assigns open content tasks that Beacon can do alone to Beacon in parallel with Forge's code work. Forge handles code tasks only. Signal, the agent that finds people who are worth one email about the product, has its first version as well. You press its button, or Helm starts it, and Claude Code searches the web for people whose site could link to the product, or whose own product fits together with it. Signal writes up to 20 drafts per project per day and proposes nobody twice. Manual searches pause at 40 waiting drafts. Scheduled runs with a selected sender can still find leads and send up to five new pitches a day. Without a selected sender, drafts wait for you to send them. GritShip does not test recipient addresses. You can edit any waiting draft inline, copy it, or open it in your mail program, look at the page on which the AI says that it read the address, and mark it sent. Or you connect Gmail with an app password of Google, or Resend with an API key, and send one draft at a time from the app with two presses. When no clear answer comes, the draft says that GritShip cannot tell whether the email went out, and it does not go out a second time by mistake. With Resend, the settings also name a DNS record that your domain lacks. GritShip keeps that secret encrypted on your Mac, and the key for it is in your keychain. [Mailbox](#work-from-mailbox) shows conversations from Gmail and the selected Resend inbox. It matches recent replies to Signal pitches, supports local task links and can check mail in the background if enabled. An AI can help summarize or draft on request. Only you can send a Mailbox reply. Your own agents have a first version too. You give an agent a name and an assignment in your own words (or start from a 1-click recipe), at most 5 agents for a project. You press its button, or let Helm start it once a day or once a week. It reads the product with the tools and under the limits of Beacon, and adds what it finds to the same list of tasks, under its name. It changes nothing, sends nothing, looks nothing up outside the product, and reaches no service itself. Where GitHub is switched on, you can choose for such an agent that GritShip gives it what `gh` reads there: the failed runs, the alerts and the 20 newest open issues. Gmail is the second service. When you connected it and switched it on for a project, you can choose for an agent of your own that it gets the newest mails in your inbox that name the product: 10 at most, of the last 14 days, each with the start of its text. GritShip only reads there, marks no mail as read and fetches no attachment. Anybody can write an issue or a mail, so Helm never gives Forge a task from a run that got some: it waits until you read it and press the button. What `gh` reads, and the mails, go to the vendor of the AI tool with the request. These switches control which GitHub and Gmail answers the agent gets.
- **How Helm breaks ties.** Expand a week in the plan to see the evidence, expected benefit, number of files cited, acceptance criteria, sensitive changes and previous failures. A fresh eligible P1 goes ahead of a routine retry. These estimates help rank comparable work and never grant permission to start a task. Automatic repository findings need a concrete reason, evidence, change and acceptance criteria. Invalid file or line citations cannot authorize work. A reported code defect needs a verifiable location.
- **Measured work** keeps the objective of its metric across task edits, starts and experiment results. Visitor-to-signup belongs to Acquire and first use belongs to Activate.
- **[Weekly work budget](site/docs/tasks/index.html#budget)** is on by default. Helm starts from the product stage and adjusts the shares of Build, Acquire, Activate and Retain using fresh measurements and recent experiment wins. Without a known stage the split starts at 40%, 30%, 15% and 15%. Helm can move up to ten percentage points per UTC week. Discovery runs have a separate order. The plan shows targets and actual use since Monday UTC. Every tenth task start favors exploration when eligible. Turn it off on Helm to return to ordinary planning. The targets do not authorize additional runs or spending.
- **[Helm’s rolling 30-day plan](site/docs/tasks/index.html#strategy)** groups work under Build, Acquire, Activate and Retain. The project reading can identify the value, audience, market, stage and documented alternatives. Repository reviews can update the evidence. Helm uses urgent work, fresh measurements, past failures and stage to choose a focus. The plan explains which eligible agent gets the first turn. Product declines favor Radar, search declines favor Beacon and a growing page that is ready for outreach can move Signal ahead. The same evidence breaks ties among eligible tasks. Schedules, approvals and AI plan limits still apply. The plan runs locally without a separate AI job. Open it from Overview or ask Helm about the next month in chat.
- **Start with a repository and a supported AI tool.** Analytics, monitoring and mail are optional. Radar traces discovery, signup, first use and return visits using repository evidence. Overview shows up to three prioritized opportunities and separate counts for tested changes and live checks. After relevant releases, a single [optional measurement suggestion](site/docs/services/index.html#outcomes) can open the matching setup. “Maybe later” hides that service for this project on this Mac for 30 days.
- **Product outcomes** in Settings → Metrics and on Overview. [Connect PostHog, Stripe or Sentry](site/docs/services/index.html#outcomes) with read access. Measurement starts on connection. Follow signup, activation, week two return, collections, recurring revenue, churn and errors. Set a target and deadline or track an existing PostHog experiment. Radar gets selected aggregate observations to investigate. Helm favors matching work in a tie. After a linked merge or release, the dashboard compares readings once a full measurement window has passed.
- **[Automatic signup and activation experiments](site/docs/services/index.html#experiments)** use a separate PostHog flag management key. With growth authorization, GritShip ranks feasible goals and declines, estimates sample size for a five-point lift and budgets 14–42 days. Radar designs one reversible signup or onboarding change. After the normal checks, review and verified release, GritShip launches a 50/50 flag. It checks assignment integrity and early exceptions, then requires mature results and an approximate 95% lower bound of at least two percentage points of lift to roll out a winner. Other completed results restore control. Existing activation-only permissions keep their original scope and thresholds. Keep the Mac awake and Helm running for timely decisions. Manual tracking remains read-only.
- **Pulse** measures Google web search for a project. In Settings → Metrics, enter your Search Console property, then choose a dedicated Google service account JSON key with restricted access. [Setup and data handling](site/docs/services/index.html#pulse). The app keeps the credential encrypted with the Mac keychain and the daily totals in the project’s `pulse.json`. It refreshes daily while Helm runs or when you press “Refresh now”. Overview compares two weeks of clicks, impressions, click-through rate and average position against an optional weekly click goal. Missing days prevent a comparison. Pulse calculates these numbers locally. Connecting Search Console automatically turns on “Find opportunities for Beacon”. Pulse compares the top page and query pairs across both weeks. Turn it off in Settings to keep only the site totals. Beacon can receive a matching page URL and performance numbers in its ordinary review. The query stays out of the AI request. Set the project’s live URL to the same hostname. Beacon checks existing pages for stale instructions and missing examples even without an integration. With Search Console, it can refresh declining pages and expand answers where both page and search term clicks grew. Pulse tracks up to three linked content tasks, compares seven days before and after each watched release or merge, and keeps the last 12 results locally. A merge may precede deployment. A later review of the same page can use earlier page click totals. Existing autopilot, review and release permissions apply.
- GritShip stays at work in the menu bar when you close its window, showing active jobs, waiting counts, project shortcuts, and "Pause all autopilot", which switches Helm off for every project. You switch it on again on the screen of Helm in each project. macOS desktop notifications are on until you switch them off. When agy gets no jobs until its new version passes the limits test, a line in that menu and one notification say so. When you open the window again, it shows your project at once. The downloaded app can also start when you log in. After you quit it, and while the Mac sleeps, nothing runs. "Quit GritShip" and `⌘Q` ask you first while a change is being pushed or released, because that cannot be taken up again.
- The first version is for the Mac only.

## Contribute

[Open an issue](https://github.com/imtiazrayhan/gritship/issues) or read [the contribution guide](CONTRIBUTING.md) for ways to help with the app, agent skills, tests and docs. [Report security problems privately](SECURITY.md).

## Develop

```sh
npm test         # runs the tests
npm run lint     # ESLint and Prettier
npm run build    # type check, then a production build in out/
npm run dist     # the build, packed into a .dmg in dist/; publishes nothing
node test/plant.mts faults.mjs  # breaks lines of the code, each in a copy, and says which ones no test notices
```

Two things are run by hand, and one folder is kept as it is:

- `node test/smoke.mts dist/mac-arm64/GritShip.app` starts the app that `npm run dist` made, and looks whether it draws its window. The app gets a home folder of its own, so it finds no project and no AI tool, and starts no work.
- `node evals/run.mjs` previews five default cases. Add `--held` to preview [all 50 cases across ten job guides](evals/README.md) and `--json` for a comparison report without prompts or replies with outcomes, actions, retries, timing and token counts. With `--start` it plays them on your own AI plan and reports each case’s grade, elapsed time and tokens. To compare routing with the account default, repeat the same cases with `--tool codex` and then `--tool codex --codex-default`. Both runs use your plan when you add `--start`.
- `test/saved` holds the files of a project as version 0.2.0 kept them, and `test/saved.test.ts` reads them with the code of today. Do not change these files. When the form of a file changes, the new version gets a folder of its own beside them.

The app’s code is in `src/`. The website in `site/` shares the Harbor palette across the landing page, docs and download form. Serve `site/` as the web root to preview it locally. The pages need no build step. The homepage map links to each teammate’s guide, and the interactive Studio example uses sample data without running agents or sending mail. `test/site.test.ts` checks the links, map, controls and shared colors.

Every page in `site/` loads TrimStats in first-party mode to measure visitor friction, Web Vitals and JavaScript errors. The Mac app does not load TrimStats.

The old invitation address at `/invite` links directly to the public download. Its optional form still posts to `api/invite.ts` for people who want a reply by email. The website uses the variables in [`.env.example`](.env.example) for that form. You can run and build GritShip without them.

### Agent skills

Each of the [ten job guides](src/main/engine/skills) describes how to do one kind of work. The job request defines permissions, rules and the answer format. GritShip bundles the guides with the app and supplies the relevant one to the selected AI tool. Chat uses shorter role instructions. A task started from chat gets its usual guide when it runs.

For example, Radar can trace repeated requests to one user action. Forge can consult separate references for [security](src/main/engine/skills/forge/references/security.md), [performance](src/main/engine/skills/forge/references/performance.md) and [interface changes](src/main/engine/skills/forge/references/interface.md). The second reader can inspect the changed files and their callers. Sentinel reviews the supplied PR diff and check evidence without file access. The [evaluation guide](evals/README.md#coverage-by-job) maps each job to a case you can inspect.

To edit a skill, open its `SKILL.md` under the folder named for the job. Keep the name and one-line description in the header. The guide goes into every request for that job. Put longer examples in separate Markdown files and specify when to read them. Jobs with file tools receive a temporary copy of the references. Keep essential advice in the guide so it works without the files. [Skill tests](src/main/engine/skill.test.ts) check references and size limits. The maximum is 8,000 characters per guide and 16,000 per reference. Each guide also has a smaller budget.

`npm run dev` logs each job's model, skill, elapsed time and available token counts. Compare the same [evaluation cases](evals/README.md) with and without `--bare` to see how the guides affect results and usage.

## Releases

A version tag such as `v1.2.0` must match the version in `package.json`. The [release workflow](.github/workflows/release.yml) runs the checks, builds the Mac installer, verifies the app signature and starts the app once. It publishes the installer and a link to the matching source on GitHub Releases. The website links to the latest release.

## License

Copyright © 2026 GritShip. The source and app in this release are distributed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`), without warranty. Earlier releases retain their own licenses.

Third-party software keeps its own licenses. The Mac app includes the required third-party notices. The website’s Poppins fonts use the [SIL Open Font License](site/fonts/OFL.txt).
