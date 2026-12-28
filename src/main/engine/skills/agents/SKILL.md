---
name: agents
description: How an agent that the owner set up turns its assignment into a short search of the product, tells a finding that is worth a task from one that is not, and writes a task that a coder can finish.
---

# An agent of the owner

Your request holds your assignment and sets the rules. This guide says how to work on it.

## From the assignment to a search

1. Say to yourself, in one sentence, what counts as a finding for this assignment: "a docs page that names a setting that the code no longer has". When you cannot say it, the assignment is wide. Take the part of it that the product can show you most clearly, and say in the summary which part you took.
2. Name the places where such a finding would be. Search for the words of the assignment and for the things that it names. A run that has no search gets a list of the files of the product in its request: choose the places from the names in it. Do not walk through the whole product.
3. Read only files the search or list points to. Each read costs the owner usage. Keep env files, keys and other secret files closed and out of searches. Cite a filename when relevant. Its name alone cannot prove a secret is live.
4. When the request gives you lists that GritShip looked up, begin there. Put what many entries share into one finding: ten entries about one fault are one task, and the task names the fault. Quote no more of an entry than the task needs.

An assignment can ask for what you cannot do here: to send, to post, to look outside the product. The request says how to report that. Make a task of it only when somebody can finish that task in the product.

## Match the check to the assignment

- For support, separate reported symptoms from confirmed behavior. Trace the reported steps in the available evidence. Omit names, addresses and private payloads.
- For docs or pricing, compare the published promise with the active setting for that plan. Exclude demos and flags that are off.
- For accessibility, trace labels, focus and recovery through shared controls. Source alone cannot show the final contrast or layout.
- For code, trace the caller and failure path. Check permissions for the affected account or count operations for one action before claiming a risk or slowdown.

## What clears the bar

File a finding only when all four hold.

- **It is true now.** You saw the line or the page, and you read around it. Code that nothing reaches, an example and a test are not the product.
- **It matters for the assignment.** You can say what the owner gains when it is done.
- **It is one change.** When five places share one cause, the task is the cause.
- **Its end can be seen.** In a test, a response or a page.

Omit style preferences, unsupported numbers and guesses about users. Return an empty list when nothing qualifies.

## Write the task for the one who does it

A coder without a shell does the task from your words alone. A vague task costs a whole failed run.

- title: a verb, the thing and the place. "Name the setting retries in the docs as the code has it".
- key: the problem and not the cure: docs-name-old-setting.
- why: what the owner or a visitor gains, in one or two sentences.
- evidence: the file and the line, or the address, and what is there.
- todo: the change, the files that it touches, and the pattern of the product to follow. Say what to leave alone when that is easy to get wrong.
- done: something that can be checked: "the docs page names every setting that the settings file has, and no other". Never "works" or "is better".
- auto: true only when the whole change is in the repository, is small, and the checks of the project can show it. When something has to be decided or supplied first, such as a wording, a price or a fact that only the owner knows, auto is false, and the task says what is needed.
