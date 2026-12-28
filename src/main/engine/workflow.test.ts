import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { exampleWorkflow, parseWorkflow } from '../../shared/workflow';
import { checksOf } from './board';
import { replay, runWorkflow, workflowHold, workflowOf } from './workflow';

it('accepts only a local page, plain targets, synthetic values and a final expectation', () => {
  expect(parseWorkflow(exampleWorkflow)?.actions[0]?.text).toBe('Example');
  expect(
    parseWorkflow('open /docs/guide.html\nfill @email email\nexpect #done')?.actions[0]?.text,
  ).toBe('test@example.invalid');
  for (const text of [
    null,
    {},
    'open /',
    'open /\nclick #ok',
    ...['//remote', '../', '/../secret', '/%2e', 'https://host', '/a?query'].map(
      (page) => 'open ' + page + '\nexpect #ok',
    ),
    ...[
      'eval foo',
      'click a',
      'click #a,b',
      'fill #a private',
      'fill #a constructor',
      'click #a #b',
      'open /two',
      'click #a\n'.repeat(10),
    ].map((step) => 'open /\n' + step + '\nexpect #ok'),
  ])
    expect(parseWorkflow(text), String(text)).toBeNull();
});

it('ties a pass to the exact workflow and saves no page data', async () => {
  const camera = { take: async () => null, jpeg: () => Buffer.alloc(0), run: async () => 0 };
  const workflow = await runWorkflow(exampleWorkflow, '/build', camera);
  const checks = checksOf({
    ran: true,
    at: new Date().toISOString(),
    steps: [{ name: 'build', ok: true }],
    workflow: { ...workflow, raw: 'private' },
  });
  expect(checks?.ran && checks.workflow).toEqual(workflow);
  expect(workflowHold(exampleWorkflow, checks ?? undefined)).toBeNull();
  expect(workflowHold(exampleWorkflow + '!', checks ?? undefined)).toContain('again');
  expect(workflowHold(undefined)).toBeNull();
  expect(workflowOf({ ...workflow, status: 'failed', step: -1 })).toBeUndefined();
  expect(workflowOf({ ...workflow, fingerprint: 'x' })).toBeUndefined();
  for (const run of [
    async () => 11,
    async () => null,
    async () => {
      throw new Error('bad build');
    },
  ])
    expect((await runWorkflow(exampleWorkflow, '/build', { ...camera, run })).status).toBe(
      'unavailable',
    );
});

const local = createRequire(import.meta.url);
function hasPlaywright() {
  try {
    local.resolve('playwright');
    return true;
  } catch {
    return false;
  }
}
it.skipIf(!hasPlaywright())(
  'replays events in an isolated Chromium world and rejects ambiguous, protected or hidden fields',
  async () => {
    const browser = await local('playwright').chromium.launch();
    try {
      const page = await browser.newPage();
      const session = await page.context().newCDPSession(page);
      const check = async (html: string) => {
        await page.setContent('<!doctype html>' + html);
        const { frameTree } = await session.send('Page.getFrameTree');
        const { executionContextId } = await session.send('Page.createIsolatedWorld', {
          frameId: frameTree.frame.id,
        });
        const flow = parseWorkflow(exampleWorkflow);
        if (!flow) throw new Error('invalid fixture');
        const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
          expression: replay(flow),
          contextId: executionContextId,
          returnByValue: true,
          awaitPromise: true,
        });
        expect(exceptionDetails).toBeUndefined();
        return result.value;
      };
      const form =
        '<input id="search" oninput="this.dataset.query=this.value"><button id="find" onclick="setTimeout(()=>document.querySelector(\'output\').textContent=document.querySelector(\'input\').dataset.query,50)">Find</button>';
      expect(await check(form + '<output data-testid="result"></output>')).toBe(0);
      expect(await check(form + '<input id="search">')).toBe(2);
      expect(await check('<input id="search" type="password">')).toBe(2);
      expect(await check(form + '<output hidden data-testid="result"></output>')).toBe(4);
    } finally {
      await browser.close();
    }
  },
  20000,
);
