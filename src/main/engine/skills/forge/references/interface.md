# Change an interaction

Start with the nearest working screen. Reuse its components, spacing, typography, colors and action labels. Give the user's next action priority. Keep existing content and navigation intact. Omit invented stats, filler copy, ornamental panels and controls without a working action.

## Follow the state

- Separate loading, an empty result and an error. Preserve useful data and typed values on failure where safe. Explain the recovery action close to the affected control.
- Trace two quick submissions and a late reply. Keep a pending action from committing twice. Restore the control on failure. Only show success once the underlying operation succeeds.
- Prefer native controls with visible labels. Keep focus visible and in a useful order. A dialog needs a keyboard way to close and a place to return focus. Expose status changes to assistive technology. Give errors a cue beyond color.
- Check the layout with a long real label, a narrow window and larger text. Keep the action reachable. Follow existing reduced-motion settings.

## Leave a check

Use the project's interaction tests where available. Start from the user's action and assert the resulting visible state, saved value or focus. For anything the tests miss, give a short keyboard and retry walkthrough in `verify`. Only claim observations that the job could make.
