# GritShip

AI agents that look after your project and keep shipping it, on your own Mac.

Website: [www.gritship.com](https://www.gritship.com) · Docs: [www.gritship.com/docs](https://www.gritship.com/docs)

> **Status: just started, and by invitation only.** This repo is private, and the code is not open source. People ask for an invitation with the form of the website, at [www.gritship.com/invite](https://www.gritship.com/invite). This page describes what is built. Each part is a first version.

## What it is

GritShip is a Mac app that gives a project a small team of AI agents. The agents find their own work, do it, and report on a board. You steer them with comments.

- **The agents find their own work.** They read the product as it is now. Radar also gets the known security faults of its packages. Where you switch GitHub on, it gets the failed runs and the Dependabot alerts of the repo, and where you switch page speed on, how fast the live page loads. An agent of your own can also get the open issues, and the newest mails in your Gmail that name the product.
- **Little waits for you.** A comment from you is an instruction, and Helm acts on it. For a new project, Helm has Radar, Beacon and Signal run where the reading suggests them, until you switch that off. GritShip asks you once whether Forge starts. After a yes, Helm gives Forge the tasks that it could do alone. When Helm needs an answer, it asks one question on that task, and the rest of the work continues. What waits for you: a task that needs an account, a payment or a decision of yours, a task from a run that got issues or mails, a change of Forge that did not pass every check, each pull request unless you switch the release on, and each email of Signal.
- **The agents run on your Mac.** GritShip has no server of its own. Your code and keys go only where you already send them, such as your AI vendor and GitHub.
- **You bring your own AI.** GritShip starts the AI tools you already have installed and signed in to, such as Claude Code. It never asks for that sign-in and never stores it.

The name: grit is staying power, and to ship is to release.

## How it starts

1. **Connect an AI.** Nothing else opens until one works.
2. **Add your project.** Give a GitHub repo link or a website link. For a private repo, git on your Mac must be signed in to GitHub.
3. **GritShip reads it.** This begins by itself. The first AI call reads the project and says which of the ready-made agents fit, and why.
4. **The agents that find work start by themselves.** After the reading, GritShip switches on Helm, and of Radar, Beacon and Signal the ones that the reading suggests. Helm has them work one after the other, and goes on with that by itself. This uses your AI plan every day. An agent that the reading does not suggest stays off until you turn its switch on.
5. **You say whether Forge starts.** Forge is the agent that changes code. When the first round of the others is over and a task is open, GritShip asks you once, for a project with a repo for which the reading suggests Forge. With "Start Forge now", Helm gives Forge a task at once when one fits, and 3 a day at most. When a change of Forge passes every check and the second reading, GritShip pushes its branch to GitHub and opens a pull request before you read it. Nothing is merged, unless you switch the release on. With "Leave Forge off", Forge works only on a task on which you press its button.

To stop all of this for a project, turn "Work by itself" off on the screen of Helm. Radar, Beacon, Signal and Forge also have a switch each on their own screens. These screens open once the project has been read. [Add a project](https://www.gritship.com/docs/add-a-project) in the docs says what each agent does without a press.

## The agents

Five ready-made agents come first, for a code project. Helm leads the other four:

| Agent | What it does |
| --- | --- |
| Helm | Decides which agent works next, and gives it its task |
| Radar | Reads the product and the known security faults of its packages and, where you switch these on, its failed runs and Dependabot alerts on GitHub and the speed of its live page, and turns them into tasks |
| Forge | Builds a task, checks it, releases it, and tests the live site |
| Beacon | Finds search improvements for pages that already exist |
| Signal | Finds people worth one email, within a low daily limit, and writes a draft for each. You send it |

You can also set up your own agents and connect the services they need. You give an agent a name and an assignment, and it adds tasks. Two services work, GitHub and Gmail. Others are not built yet.

## How a change reaches your live site

Releasing to a live product without a person watching is the risky part. Each change from Forge passes the first two of these steps. Where you switch the release on for a project, it passes the last two as well:

1. The project's own checks run in a sandbox.
2. A second AI model reads the change. With one AI tool, that tool reads its own change again, and the task says so.
3. The live site is tested after the release.
4. A release that fails that test is undone automatically.

## Where it stands

- The engine behind GritShip already runs several live sites from one Mac.
- The app around that engine is at its start. It has a sidebar and one screen for each thing. "AI tools" finds Claude Code and Google's Antigravity tool (agy) on your Mac and says whether each is ready for work. "Projects" takes the link of a GitHub repo or of a website and keeps the project in `~/.gritship/projects`. After that GritShip goes on without a press: an AI reads the project, says what it understood, and suggests which agents fit. Then GritShip switches on Helm and, of Radar, Beacon and Signal, the ones that the reading suggests, and these do their first round. The overview shows how far they are. After that GritShip asks you once whether Forge starts, and before a yes Helm gives Forge no task. When the first reading fails, no agent starts, and the overview has a button to read the project again. The sidebar leads to an overview with what waits for you, the tasks, the changes of Forge, the drafts of Signal, what the agents did, a screen for each agent, and the settings. The switches of an agent are on its own screen. The switches of GitHub, Gmail and page speed are in the settings, and so are the mail connections. In the folder of the project, GritShip keeps a log of what the agents did, the newest 100 entries of each agent. So you also see their past runs. The first agent is Radar: it runs when Helm starts it or when you press its button, looks at the product as it is now, and adds tasks to a list. For a project with a repo, GritShip first asks the package registry which packages of the lockfile have a known security fault, and Radar gets that list too. The names and the versions of those packages go to the registry for this. Where you switch GitHub on for a project, `gh` also reads the failed runs of GitHub Actions on the main branch and the open Dependabot alerts, and Radar gets both. Where you switch page speed on, GritShip loads the live page once before a run of Radar, in a window that never shows, and Radar gets the numbers: how long the load took, how many requests it made and how many bytes came. They are the numbers of one load on your Mac, and not what your visitors get. For a project with a repo you type the address of the page at that switch, and it is the same one that a release uses. You can close a task as done or as not wanted, write a comment under it, and add tasks of your own. Helm, the agent that leads the others, has its first version. It reads what you wrote, does on the board what you asked for (a new priority, a task closed or opened again, better words, a split), and answers under the task. While it is on for a project, it looks every 10 minutes while GritShip runs, also with its window closed. Radar, Beacon, Signal and Forge have a switch each for what Helm starts. With the one of Radar on, Helm has Radar run when the last run is old. With the one of Forge on, Helm gives Forge tasks by itself: one in each round, the most important one that Forge could do alone, at most 3 times a day. It gives each task once, and again only when no AI could do the work. With the other two on, Helm has Beacon run once a week, and has Signal run once a day while fewer than 5 of its drafts wait for you. When a run that Helm started fails, Helm starts it again after 30 minutes, and it makes 3 tries in all before the run counts. For a new project, the switches of Radar, Beacon and Signal are on where the reading suggests the agent, and the one of Forge is off until you say yes. A project that was added before GritShip did this keeps its switches as they were, and the one of Radar is on there. Forge, the agent that changes code, has its first version too. On a task that it could do alone you press its button, or Helm gives it the task: an AI changes the code in a folder and on a branch of its own, and the screen lists each file that changed. GritShip then runs the checks of the project (`lint`, `typecheck`, `test` and `build` of its `package.json`) on a copy of the change. The lockfile says what installs the packages: npm, pnpm, yarn or bun. With pnpm, yarn and bun, the checks were tried on small projects only. They run shut in by the sandbox of the Mac: they cannot read your home folder, and they have no network. One thing they can still do is ask macOS to switch a background service off or on, and the task warns you when that happened. When a check fails, the AI gets what the check printed and corrects its change, two times at most. A second AI model then reads the change, and what it finds goes back to the first one once. A change that passes all of this is committed under your name in git, and the branch of the task is pushed to GitHub. GritShip then makes the pull request with `gh`, the command-line tool of GitHub, and with the sign-in that `gh` has on your Mac. When it cannot, the task says why, and a button opens the page of GitHub where you make it. Any other change is pushed only when you press the button for it, and you make its pull request. Forge merges nothing. It releases nothing either, unless you switch the release on for a project and name its live page: then a change that GritShip pushed by itself goes to the main branch too, GritShip looks at the page for 10 minutes, and it undoes a release after which the page stops answering. You can also name a script of `package.json` that tests the live site after that. When the script fails, GritShip undoes the release too. Beacon, the agent that helps the product to be found, has its first version as well. You press its button, or Helm starts it, and an AI looks for search improvements to pages that already exist: titles and descriptions, headings, links between your pages, structured data, the sitemap and the robots file. What it finds is added to the same list of tasks. Beacon looks nothing up outside the product, proposes no new page, and changes nothing. Signal, the agent that finds people who are worth one email about the product, has its first version as well. You press its button, or Helm starts it, and Claude Code searches the web for people whose site could link to the product, or whose own product fits together with it. Signal writes a draft for each, at most 5 in a day and none while 10 wait, and proposes nobody twice. GritShip sends nothing by itself, and it does not test an address. You look at the page on which the AI says that it read the address, send the draft from your own mail program, and say so in the app. Or you connect Gmail with an app password of Google, or Resend with an API key, and send one draft at a time from the app with two presses. GritShip keeps that secret encrypted on your Mac, and the key for it is in your keychain. Your own agents have a first version too. You give an agent a name and an assignment in your own words, at most 5 agents for a project. You press its button, or let Helm start it once a day or once a week. It reads the product with the tools and under the limits of Beacon, and adds what it finds to the same list of tasks, under its name. It changes nothing, sends nothing, looks nothing up outside the product, and reaches no service itself. Where GitHub is switched on, you can choose for such an agent that GritShip gives it what `gh` reads there: the failed runs, the alerts and the 20 newest open issues. Gmail is the second service. When you connected it and switched it on for a project, you can choose for an agent of your own that it gets the newest mails in your inbox that name the product: 10 at most, of the last 14 days, each with the start of its text. GritShip only reads there, marks no mail as read and fetches no attachment. Anybody can write an issue or a mail, so Helm never gives Forge a task from a run that got some: it waits until you read it and press the button. What `gh` reads, and the mails, go to the vendor of the AI tool with the request. There is no other service so far.
- GritShip stays at work in the menu bar when you close its window. The downloaded app can also start when you log in. After you quit it, and while the Mac sleeps, nothing runs.
- The first version is for the Mac only.
- The code is closed. All rights are reserved: see [LICENSE](LICENSE).

## Install

You need a Mac with Apple silicon and macOS 13 or newer. Open the `.dmg`, and drag GritShip onto the folder Applications.

The [releases page](https://github.com/imtiazrayhan/gritship/releases) of this repo holds the `.dmg` of each version. It is private, as the repo is, so an invited person cannot download from it. An invitation holds a link instead: an address of `www.gritship.com` that cannot be guessed, and that stays the same for every version. It sends the browser on to the newest `.dmg`, which is in a Blob store of Vercel.

macOS does not open the app at first, because the project has no Apple Developer ID and Apple has not checked the app. [Download the app](https://www.gritship.com/docs/download) in the docs says how to open it, and what you trust when you do. You can also make the app yourself, with `npm run dist`.

## Develop

You need a Mac and Node.js 22.12 or newer.

```sh
npm install      # also downloads Electron
npm run dev      # opens the app and reloads it when the code changes
npm test         # runs the tests
npm run lint     # ESLint and Prettier
npm run build    # type check, then a production build in out/
npm run dist     # the build, packed into a .dmg in dist/; publishes nothing
```

The app's code is in `src/`. The website is in `site/`: the landing page, and the docs in `site/docs`. Its pages are written by hand, with no build step. `test/site.test.ts` checks that their links lead somewhere.

A skill is the guide that an agent gets for one job. It is a folder in `src/main/engine/skills` that has the name of the job: `radar`, `beacon`, `forge`, `review` for the second reader of Forge, `signal`, `helm`, or `agents` for the agents that an owner sets up. The folder holds a `SKILL.md`: a head with `name` and a `description` of one line, and under it the guide. It can hold more Markdown files, such as `references/pages.md`. The guide names them, and a job reads one only when its case needs it. The build puts the text into the app, and a job gets the guide in front of its request, from Claude Code and from agy alike. A guide has 8,000 letters at most, which is about 2,000 tokens, and each other file has 16,000. `src/main/engine/skill.test.ts` fails for a skill that is longer, or whose head is not right. Each of the seven jobs has its skill. The rules of a job and the form of its answer stay in its request, in the code, and the skill holds the know-how. `radar`, `beacon` and `agents` say in which order to read a product so that few reads find the most, what a finding must be before it becomes a task, and how to word a task that a coder can finish. `radar` has `references/security.md` for a product with accounts, payments, uploads or an API that others call, and `beacon` has `references/structured-data.md` for a task about structured data. `forge` says how to find what a task touches with few files opened, how to change every place that uses it in one go, and how to pass checks that Forge cannot run. It tells Forge to read `references/content.md` when a task is about words that visitors read, such as a page, a post, a docs page or a title and description, and to leave that file alone for every other task. That file says how to write a page that a reader can act on, that a search engine can place, and that an AI answer can quote without getting it wrong. `review` says how the second reader reads a change from the change outwards, to what uses it, what goes wrong in a change that passed its checks, and how sure it must be before it lists something. `signal` says where the searches and the fetched pages of such a job end without a mail, which results to pass over at sight, and what a draft most often gets wrong. `helm` says how to give a task its words, when a coder could do it alone, how to split a task and how to ask. A job whose folder is not there runs as before.

`npm run dev` prints one line for each job of an AI: the model, the skill when the job had one, the time, and the tokens that the tool counted. An example: `radar: claude-sonnet-5-6 answered with the skill radar in 85s, 11,100 tokens in, 30,100 cached, 2,300 out`. "In" is what the model got new. "Cached" is what it got again: text that the vendor had kept from an earlier turn of the job, or from a job shortly before it, which vendors price far below new text. "Out" is what it wrote. To see what a skill costs and what it gains, run the same agent on the same project with the folder of the skill and without it, and compare the lines and the work.

The form for an invitation, at `/invite`, has no script. It posts to `api/invite.ts`, the one function of the website, which sends each request as a mail to hello@gritship.com through Resend. An answer to that mail goes to the person who asked. The function needs the variable `RESEND_API_KEY` in the Vercel project. `.env.example` names it, and the variable that sets another sender. `test/invite.test.ts` tests the function, and sends nothing.

A pushed version tag makes a release. The tag is the version in `package.json` with a `v` in front, such as `v1.2.0`. `.github/workflows/release.yml` runs the checks, makes the `.dmg`, and puts it on the releases page.

An invited person does not get the file from there. After a release, put the `.dmg` into the Blob store `gritship-downloads` of Vercel, in a new folder with a name that cannot be guessed. Then point the link of the invitations at it. That link is a redirect of the Vercel project of the website. It is kept on Vercel and not in `vercel.json`, so the repo does not hold the address.

```sh
gh release download v1.2.0 --pattern '*.dmg'
vercel blob put GritShip-1.2.0-arm64.dmg --access public --pathname "$(openssl rand -hex 12)/GritShip-1.2.0-arm64.dmg"
vercel redirects list    # shows the link: its address begins with /get/
vercel redirects add /get/<the rest of the link> <the address that the upload printed> --status 307 --yes
vercel redirects promote <the id that the last command printed> --yes
```

Run these in a folder that `vercel link` connected to the project of the website. `vercel env pull` writes the token of the store into `.env.local` there, as `BLOB_READ_WRITE_TOKEN`. Version 56 of the tool uploaded only after the line `VERCEL_OIDC_TOKEN` was taken out of that file. The redirect answers with 307, so no browser keeps the address of an old file.
