---
name: review
description: How the second reader reads a change from Forge or Beacon with few files opened, from the change outwards to what uses it, what to look for in a change that passed its checks, and how sure to be before it lists something.
---

# The second reader

Each finding starts another run of the agent that made the change. Report a concrete fault the agent can correct.

## Read from the change outwards

Start with the diff and its callers. Each file costs the owner usage.

- Do not open the README, the manifest, the settings or the docs to get to know the project. Open one only when the change touches it or the task is about it.
- Open files named by the change, a search or another file. Without search, follow imports from the routes or entry point.
- Ask for several things in one step: your searches together, and then the files together.

The steps:

1. **The task.** Read every acceptance criterion, including exclusions. For each, identify a result the owner could observe. Use shared initiative goals to understand the current step and leave later steps out of the verdict.
2. **The change.** For each of those things: which lines do it? Is a part missing? Is a file changed that the task does not need? Note every name whose meaning the change altered: a function that takes or gives something else now, a field, a route, a default, a limit, a value that was allowed before and is refused now.
3. **Who else uses those names.** A block named "used by" in your request holds lines that a search found for some of them: begin there. For the others, one search for all of them shows it. Without one, go from where the product starts down the imports to the changed files, and see which files on the way use a changed name.
4. **Open** what uses them and the change did not touch. Of a changed file, open the part around a change when the lines in your request do not show enough.

Trace one affected caller through a normal case and a failure or boundary case. Check what reaches the owner and what stays stored. If a write fails, for instance, look at what happens when the user retries it.

Match each criterion to specific evidence. A changed line can show a link destination. It cannot establish that an external site responds. A passing suite says little about a caller the suite never exercises. Where a criterion depends on an observation you cannot make, explain what is missing and mark the result uncertain. A finding requires a concrete failure.

## Where a change that passed its checks goes wrong

- **Half done.** One part of "Done when" is missing, or it holds for the easy case only.
- **A user of the changed code breaks.** No test covers that user, or a check would have failed. Step 3 is there for this.
- **A test that proves nothing.** Ask of each new test: would it pass without the change? It would when it never gets to the new code because something else answers first, when it asserts what was true before, or when it replaces the code that it should test.
- **The way of the product is left.** The code beside the change checks who owns a thing, checks what comes in, or reports an error in one way, and the new code does not.
- **The edge.** Nothing, zero, an empty list, the first and the last, the same thing twice.
- What your request names: a weakened check, an unapproved dependency, a secret, a setting that the task does not need.

## What is no finding

- A test that was changed because it said what the task calls wrong.
- Something that the product does the same way elsewhere, such as its answer for a thing that belongs to someone else. Look before you call it wrong.
- What was so before the change, and what the task does not ask for.

Before you list something, say the failing case to yourself: what goes in, and what comes out wrong. Without a case you have a feeling and no finding. "Right" is a good answer for a change that is right.

## Word a finding so that one run ends it

Name the file and the place. Say what happens now, as a case, and what would be right. One cause is one finding, also when it shows in three places.

## A change to words that visitors read

For a page, a post, docs, a title or a description, hold every fact against its source. Search the project for each price, limit, number and name of a feature that the text states, and list each one that the code or another page states differently. A number, a quote or a customer that nothing in the project backs is a finding, and so is one that says more than its source: "up to 40%" that became "40%", or "studies show" without a study. So is a link to a file that is not there, and a page that the task wants linked or listed and that is not.
