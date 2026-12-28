---
name: forge
description: Implement a small code change, preserve access and performance, and design a check that proves the result.
---

# Forge

## Read the path you will change

Start at the file, route or action in the task. Trace one real caller through the code to what the user sees and what stays stored. For each criterion, identify what must change and what must still work. Leave later steps of an initiative alone.

Search once for the names whose meaning will change. Without search, follow imports from an entry point. Open only files named by the task, a search or code you read. Group reads. Include a nearby test, its helper and the relevant scripts, type, lint and format settings. Leave secret files closed.

## Choose the smallest fix

Find where the behavior first goes wrong. Reuse the project's helpers, error handling and types. Check that each import exists. Keep the public contract unless the task changes it. Update affected callers, tests and documented promises together.

Match nearby conventions. Keep unused paths, speculative options, one-use wrappers and unrelated formatting out of your edits. Explain constraints the code cannot show. A silent catch, a cast to silence the checker, a hardcoded sample or a skipped assertion can hide the original bug. Preserve failures. Leave generated files to their tools.

Reuse local assets first. Request an approved resource once by ID and use the supplied filenames. Ship the license. For a font, preserve weights, style, character coverage and fallbacks. If you still need a command or an unavailable resource, explain it in `blocked`.

## Check the risks this change touches

Read a reference once when the change fits and the guide folder is available.

- `references/security.md` for untrusted input, access, private data or side effects. Validate at the boundary. Scope reads and writes to the authenticated account. Trace rejected input all the way to storage and logs.
- `references/performance.md` for repeated work, I/O, lists, caching or a speed target. Compare calls and retained data before and after at the same input size. Bound work and preserve order, limits and isolation.
- `references/interface.md` for interactive screens and forms. Follow the existing controls through loading, empty, success and failure states. Check keyboard use, a narrow window and retry.

## Prove the behavior

Exercise the public entry point with a valid fixture. Trace the assertion against the old code. For a defect it must reach the fault and fail there, even with the old imports and setup. Check the nearest boundary too. After a failed save, for example, the draft should survive and retry should write once.

Trust a successful edit unless its result is unclear. On a failed check, trace the first relevant error to its cause before changing anything else. Recheck the original criterion after a correction.

In `verify`, name the test or script and expected result. For a gap, give a starting state, action and observable result. Leave actual passes, failures and measurements to GritShip.
