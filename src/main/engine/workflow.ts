import { createHash } from 'node:crypto';
import { parseWorkflow, type Workflow, type WorkflowResult } from '../../shared/workflow';
import type { Checks } from '../../shared/board';
import type { Camera } from './pictures';

const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex');

export function workflowOf(raw: unknown): WorkflowResult | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { fingerprint, status, step } = raw as Record<string, unknown>;
  if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) return;
  if (status === 'passed' || status === 'unavailable') return { fingerprint, status };
  if (
    status === 'failed' &&
    typeof step === 'number' &&
    Number.isInteger(step) &&
    step >= 2 &&
    step <= 10
  )
    return { fingerprint, status, step };
  return;
}

export async function runWorkflow(
  text: string,
  site: string,
  camera?: Camera | null,
): Promise<WorkflowResult> {
  const flow = parseWorkflow(text);
  const id = fingerprint(text);
  const step = flow && camera?.run ? await camera.run(site, flow).catch(() => null) : null;
  if (flow && step === 0) return { fingerprint: id, status: 'passed' };
  if (
    flow &&
    step !== null &&
    Number.isInteger(step) &&
    step >= 2 &&
    step <= flow.actions.length + 1
  )
    return { fingerprint: id, status: 'failed', step };
  return { fingerprint: id, status: 'unavailable' };
}

export function workflowHold(text: string | undefined, checks?: Checks): string | null {
  if (text === undefined) return null;
  const outcome = checks?.ran && checks.workflow;
  if (!parseWorkflow(text) || !outcome || outcome.fingerprint !== fingerprint(text))
    return 'The current browser workflow has not run on this change. Run the checks again.';
  if (outcome.status === 'failed')
    return 'The browser workflow failed at step ' + outcome.step + '.';
  if (outcome.status !== 'passed')
    return 'The browser workflow could not run. Check the static build and starting page.';
  return null;
}

// Runs in the isolated world. The page receives only normal DOM events. Only the failing
// line number comes back across the boundary. The camera also enforces a wall-clock limit.
export const replay = ({ actions }: Workflow) => `(async () => {
  const actions = ${JSON.stringify(actions)};
  for (const [index, {kind, selector, text}] of actions.entries()) {
    const until = performance.now() + 1500;
    while (true) {
      const matches = document.querySelectorAll(selector);
      const field = matches[0];
      if (matches.length > 1) return index + 2;
      if (field instanceof HTMLElement && field.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
          field.offsetWidth && field.offsetHeight) {
        if (kind === 'expect') {
          if (!text || field.innerText.trim().replace(/\\s+/g, ' ') === text) break;
        } else if (!field.matches(':disabled,[aria-disabled="true"]') && !field.closest('[inert]')) {
          field.scrollIntoView({block:'center'});
          const rect = field.getBoundingClientRect();
          if (field.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))) {
            if (kind === 'click') {
              if (field.matches('input[type=file],input[type=password]')) return index + 2;
              field.click();
            } else {
              if (!(field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement &&
                  ['text','email','search'].includes(field.type))) || field.readOnly) return index + 2;
              field.focus();
              field.value = text;
              for (const type of ['input','change']) field.dispatchEvent(new Event(type, {bubbles:true}));
            }
            break;
          }
        }
      }
      if (performance.now() >= until) return index + 2;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  }
  return 0;
})()`;
