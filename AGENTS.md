# Project
GritShip is a Mac desktop app for founders and small teams who run a web product. It gives a project a team of AI agents that find their own work, do it, and report on a board.
It does not do these things:
- It does not run a server of its own. The agents run on the user's Mac.
- It does not ask for, read, or store an AI plan sign-in. It starts the AI vendor's own installed tool.
- It does not take payment or check license keys.
- It does not run on Windows or Linux.

Stack: TypeScript 7 on Node.js, Electron 45 for the Mac app, React 19 and Vite 8 for the screens. Tests: Vitest 5. Lint: ESLint 10 and Prettier 3. Package manager: npm.

# Commands
No commands exist yet. Add each one here when it first works.
- Install: not set
- Test: not set
- Lint: not set
- Build: not set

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

# Dependencies and license
- Ask before you add a dependency.
- Make sure that its license is compatible with MIT.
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
