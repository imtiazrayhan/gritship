# Preserve the boundary

Trace the changed value from its source to the first privileged operation. Include stored input, imports, messages, model output and background jobs. A type declaration alone says nothing about data arriving at runtime.

## Who can do what

- Take identity and account from the trusted session. Resolve the requested object within that account and check permission for this action. Carry the same scope through bulk operations, secondary lookups, exports and caches.
- Reuse the server's existing guard. Hiding a button still leaves its handler callable. Preserve the project's response for denied or absent records without disclosing which ones exist.
- Accept only the fields the caller may set. Validate shape, size, ranges and allowed values before use. Derive privileged fields such as roles, prices and owner IDs from trusted state. If policy is missing and the choice changes access, identify the decision in `blocked`.

## Where the value goes

- Use parameter binding for values and an explicit list of supported identifiers for dynamic sort fields. Render text through the normal escaping component. Keep rich text on the project's sanitized path.
- Use existing safe file and network helpers. Preserve destination checks across redirects and containment checks when resolving files. Keep command arguments separate from the executable.
- Return only the fields the caller needs. Keep credentials, private payloads and internal errors out of client output, examples, logs and test snapshots. Refer to a secret by location only.

## What happens twice

Verify the source of an event before applying it. Preserve existing transactions and deduplication across retries and concurrent delivery. A separate check followed by a write can race. If two deliveries can both proceed, use the project's atomic operation.

## Check both sides

Use synthetic records. The authorized caller succeeds. Repeat with another account requesting the same object, and with invalid input. Check the denial and that no write, send or disclosure occurred. For a retry, check the final state and the number of effects. Keep a focused regression assertion independent of any new helper.
