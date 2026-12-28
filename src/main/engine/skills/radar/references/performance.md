# Find avoidable work

Use this for a product with repeated requests, large lists or resources that outlive the action. Follow one reachable action. Name what grows, the operation that repeats and the limit that applies. Check the caller and the implementation of the helper. Skip a hypothesis you cannot substantiate.

## Repeated requests

Trace a refresh, a save or one keystroke through its handlers. Count calls for one user action. Are two views independently fetching identical data? Does each row make a separate trip to storage when the project already loads the same data together? Check keys, account scope and freshness before suggesting reuse.

Rule out false alarms. A shared request may already combine the calls. Different filters, permissions or freshness requirements may require different results. A development-only render says little about production.

## Large lists

Find the largest input the caller admits. A page that shows ten records can still read every record before slicing. A lookup that rescans a growing list for each item can do far more work than the existing indexed lookup. Compare the work for two reachable sizes and check the contract for ordering, repeated IDs and missing values.

Rule out false alarms. Check for a tiny fixed collection, a query builder that applies the limit in storage, or a helper already backed by a map. A loop by itself establishes no problem.

## Resources that persist

Trace opening, closing and reopening a screen. Pair each subscription, timer or request with its cleanup, including error and early return paths. Check whether an owner or framework releases it automatically. A useful finding explains the duplicate effect or retained resource after a specific sequence.

## What the task should prove

Cite the caller and the cause. For example, one refresh of a page with 20 rows starts 20 identical lookups for the same account. A check can count the calls and compare all 20 rendered rows. Preserve isolation between accounts. For live-page measurements, pair the supplied metric with its source evidence. Leave milliseconds, percentages and business impact out unless measured.
