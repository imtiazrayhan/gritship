export const workflowLimit = 1400;
export const exampleWorkflow = 'open /\nfill #search sample\nclick #find\nexpect @result Example';
const samples = { sample: 'Example', name: 'Test Person', email: 'test@example.invalid' };

export interface Workflow {
  page: string;
  actions: { kind: 'click' | 'fill' | 'expect'; selector: string; text: string }[];
}

export interface WorkflowResult {
  fingerprint: string;
  status: 'passed' | 'failed' | 'unavailable';
  step?: number;
}

/** Only literal selectors and synthetic input. A workflow cannot name a host or a script. */
export function parseWorkflow(value: unknown): Workflow | null {
  if (typeof value !== 'string' || value.length > workflowLimit) return null;
  const [first, ...lines] = value.trim().split(/\r?\n/);
  const page = first?.match(/^open (\/(?:[\w-]+\/)*(?:[\w-]+(?:\.html)?)?)$/)?.[1];
  if (!page || page.length > 160 || lines.length > 9) return null;
  const actions: Workflow['actions'] = [];
  for (const line of lines) {
    const [, kind, target, extra = ''] =
      /^(fill|click|expect) ([@#][\w-]{1,64})(?: (.{1,120}))?$/.exec(line.trim()) ?? [];
    if (!target || (kind !== 'click' && kind !== 'fill' && kind !== 'expect')) return null;
    if (kind === 'click' && extra) return null;
    if (kind === 'fill' && !Object.hasOwn(samples, extra)) return null;
    const selector = target.startsWith('@')
      ? '[data-testid="' + target.slice(1) + '"]'
      : '[id="' + target.slice(1) + '"]';
    const text =
      kind === 'fill' ? samples[extra as keyof typeof samples] : extra.replace(/\s+/g, ' ');
    actions.push({ kind, selector, text });
  }
  return actions.at(-1)?.kind === 'expect' ? { page, actions } : null;
}
