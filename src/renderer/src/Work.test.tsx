// What Forge did for a task, drawn as text without a window: what it says of GitHub, and which
// button opens a page there. What the sentences say is tested in forging.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Forged, Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Project } from '../../shared/project';
import { pulled, shipped } from './forging';
import { Work } from './Work';

const at = '2026-12-25T09:45:00.000Z';
const project = { name: 'thing', repo: 'https://github.com/owner/thing' } as Project;
const change = (more: object = {}): Forged =>
  ({
    ok: true,
    at,
    by: 'claude',
    branch: 'gritship/task-4',
    folder: '~/.gritship/projects/thing/work/task-4',
    files: [{ path: 'src/Footer.tsx', added: 1, removed: 1 }],
    more: 0,
    pushed: { ok: true, at, commit: 'a'.repeat(40), base: 'main' },
    ...more,
  }) as Forged;

/** The part of Forge as HTML, with the quotes as a reader sees them. */
const drawn = (forged: Forged, step: Forge['step'] = null) =>
  renderToStaticMarkup(
    <Work
      task={{ id: 4, auto: true, forged } as Task}
      project={project}
      at={step ? 4 : null}
      step={step}
      stop={null}
      live={null}
      locked={false}
      start={() => {}}
      check={() => {}}
      push={() => {}}
      page={() => {}}
      discard={() => {}}
    />,
  ).replaceAll('&quot;', '"');
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)</g)].map(([, on]) => on);

describe('Work', () => {
  it('names the pull request, and the button opens it', () => {
    const did = change({ opened: { ok: true, at, number: 12 } });
    const html = drawn(did);

    expect(html).toContain(`<p class="note">${pulled(did)?.said}</p>`);
    expect(buttons(html)).toContain('Open pull request 12');
    expect(buttons(html)).not.toContain('Open the pull request page');
  });

  it('says why there is no pull request, and keeps the button of the page', () => {
    const did = change({ opened: { ok: false, at, why: 'access', detail: 'gh auth login' } });
    const html = drawn(did);

    expect(html).toContain(`<p class="note">${shipped(did)?.said}</p>`);
    expect(html).toContain(`<p class="note problem">${pulled(did)?.said}</p>`);
    expect(buttons(html)).toContain('Open the pull request page');
  });

  it('says that the pull request is made, while gh is at work', () => {
    const html = drawn(change(), 'open');

    expect(html).toContain('GritShip now makes the pull request there');
    // The page that is offered after this is not offered yet, and Forge is past its own work.
    expect(html).not.toContain('The button below');
    expect(html).not.toContain('Forge is at work on this task');
    expect(html).toContain('src/Footer.tsx');
    expect(buttons(html)).toEqual(['Forge is at work…']);

    // Why the change was not released is said by then.
    const url = 'https://thing.example/';
    const released = { ok: false, at, why: 'down', detail: null, url };
    expect(drawn(change({ released }), 'open')).toContain('GritShip did not release the change');
  });
});
