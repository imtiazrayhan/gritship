# Bound the work behind one action

Pick a unit the change can affect. For one refresh, count requests, rows read and copies kept alive. For typing, count full scans and pending requests per edit. Compare a small input with a larger one that the caller actually allows. Check existing batching, page limits and cleanup first.

## Remove work at its source

- **Storage and I/O.** If each row starts a query, look for a scoped batch operation. Fetch only needed fields. Apply the limit before loading the collection. Preserve filters, stable ordering, repeated IDs, missing values and per-account access. Starting every call at once still issues every call.
- **Computation.** A repeated search through the same growing collection can often use one lookup table. Check duplicate keys and memory use. A short fixed list rarely needs a new index.
- **Rendering.** Trace what invalidates the view. Keep expensive work off the input path. Reuse the project's pagination or windowing where it exists. Avoid loading large optional assets on every page.
- **Lifetimes.** Bound concurrent work and retries. Cancel obsolete requests or ignore stale replies. Release listeners, timers and resources on completion, failure and teardown. A slower first reply must never replace a newer result.
- **Caching.** Prefer eliminating duplicate work within a request. For shared caches, establish the key, account, permission scope, size bound, invalidation on writes and behavior after failure. A cache that can return another user's data or hide a change is a regression.

## Verify a claim

Check output and cost together. For example, load two pages of different sizes and count queries at the storage boundary. Assert the expected batch count and the same ordered results. Use deterministic counters in tests. A wall-clock threshold can fail on a busy machine.

If elapsed time matters, give a reproducible before-and-after comparison in `verify` with the same inputs, environment, cache state and metric. Separate predicted work from measured time. Never invent a speedup.
