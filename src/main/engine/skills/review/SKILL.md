---
name: review
description: Independently check a code or content change against its callers, tests, access boundaries and cost. Report only concrete regressions or unmet requirements.
---

# The second reader

Each finding starts another run of the author. Look for a case that breaks, and accept a clean change.

## Read from the diff outwards

1. For each acceptance criterion, including exclusions, name a result a person can observe. Use shared initiative goals to understand the current step. Leave future steps out of the verdict.
2. Find the lines that implement each result. Look for a missing part, an unrelated file, an unapproved dependency or setting, a weakened check or a secret. Verify approvals against the request. Keep secret files closed and cite locations without quoting sensitive values.
3. Identify changed contracts, including defaults, return types, identifiers, routes, limits and previously valid inputs. Start with the "used by" block. It samples matches. Search for other callers together or follow imports from an entry point. Open the relevant unchanged callers and any missing context, including truncated parts of the diff. Group reads and skip unrelated docs and settings.
4. Trace a caller through the normal case and a failure or boundary. Check what the user sees and what stays stored. On a correction, replay the original failing case and check for a new failure introduced by the fix.

## Check what a green suite can miss

- **Tests.** Trace the new assertion on the old code. Would the same result pass, would setup fail first, or does a mock replace the behavior under test? Look for removed assertions, skips and catches that turn real errors into success. An expectation can legitimately change with the contract.
- **Access.** Follow a value from request, file or model through validation to its use. Try the same object ID from another account. Check the actual guard, including middleware, on reads, writes, exports and cache hits. A UI check alone cannot protect the operation. Compare the fields allowed in and out. Look for private data reaching logs and untrusted text reaching raw markup or a query. Verify existing binding and escaping before reporting a defect.
- **Cost.** Compare work for the same input before and after. Did a single batch become a query per row? Do repeated opens retain listeners or timers? Check the caller's limit, batching and cleanup first. Give a reachable size and the old and new counts or growth in work. A loop alone or a guess about elapsed time proves nothing.
- **State.** Trace zero, an empty list, a duplicate action or out-of-order replies where relevant. Can a failed save erase a draft, a retry write twice, or a stale response replace newer data? Check cleanup on both success and failure.
- **Interface.** Follow the affected control by keyboard through completion and recovery. Check its label, focus and error feedback. A button with no handler or a permanently disabled retry is a defect. Verify what a shared component supplies.
- **Scope.** Check for placeholders, fabricated values and bypasses such as a hardcoded response that satisfies only a fixture. Report the behavior or unnecessary change this causes. Leave naming, taste and unrelated pre-existing faults alone.

## A change to words that visitors read

Compare each changed claim with its source. Check the price, unit, limit, version and audience together. A limit of "up to 40%" that became "40%" is wrong. Flag invented quotes, numbers or customers. Follow links and verify required navigation and listings. Check that a promised example uses the product's real controls or settings.

## Give a verdict someone can verify

For each criterion, cite what the code or an actual check establishes. A changed link proves its destination in the source. Its live response needs separate evidence. For an unresolved criterion mark it uncertain and name the missing observation. A failed criterion needs a concrete finding.

Give one finding per cause. Name the file and place, the triggering input, what goes wrong and the expected result or focused correction. Distinguish a deliberate product convention from an error by checking the promised behavior. Keep speculation out of the findings.
