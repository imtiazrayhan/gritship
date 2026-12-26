// What Forge did for a task, drawn as text without a window: what it says of GitHub, and which
// button opens a page there. What the sentences say is tested in forging.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Checks, Forged, Task } from '../../shared/board';
import type { Forge } from '../../shared/forge';
import type { Project } from '../../shared/project';
import { launched, pulled, shipped } from './forging';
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
      script={undefined}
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
    expect(html).not.toContain('The button at the top');
    expect(html).not.toContain('Forge is at work on this task');
    expect(html).toContain('src/Footer.tsx');
    expect(buttons(html)).toEqual(['Forge is at work…']);

    // Why the change was not released is said by then.
    const url = 'https://thing.example/';
    const released = { ok: false, at, why: 'down', detail: null, url };
    expect(drawn(change({ released }), 'open')).toContain('GritShip did not release the change');
  });

  describe('after a release that a script of the owner tests', () => {
    const script = 'test:live';
    const out = {
      ok: true,
      at,
      commit: 'a'.repeat(40),
      base: 'main',
      url: 'https://thing.example/',
      test: 'held',
    };
    const tried = (end: Checks | null, more: object = {}) =>
      change({ released: { ...out, trial: { script, end }, ...more } });

    it('says that the script runs, and offers nothing meanwhile', () => {
      const did = tried(null);
      const html = drawn(did, 'trial');

      expect(html).toContain(`<p class="note">${launched(did, true)?.said}</p>`);
      expect(html).toContain('GritShip now runs your script test:live');
      expect(html).not.toContain('Forge is at work on this task');
      expect(buttons(html)).toEqual(['Forge is at work…']);
      // With the app closed in between, it is the same record and other words.
      expect(drawn(did)).toContain(`<p class="note problem">${launched(did, false)?.said}</p>`);
    });

    it('shows the end of what a script printed that failed, as text', () => {
      const step = { name: script, ok: false, secs: 4, out: 'expected <h1>, got\u202e nothing' };
      const undo = { ok: true, at, commit: 'b'.repeat(40) };
      const did = tried({ ran: true, at, steps: [step], left: [] }, { undo });
      const html = drawn(did);

      expect(html).toContain(`<p class="note problem">${launched(did, false)?.said}</p>`);
      expect(html).toContain(
        '<pre tabindex="0" aria-label="The end of what your script printed">expected &lt;h1&gt;, got\\u{202e} nothing</pre>',
      );
    });

    it('shows nothing printed for a script that passed, and the marks that changed meanwhile', () => {
      const marks = { changed: [{ name: 'com.example.sync', off: true, was: null }], more: 0 };
      const steps = [{ name: script, ok: true, secs: 4, out: null }];
      const html = drawn(tried({ ran: true, at, steps, left: [], marks }));

      expect(html).toContain('Your script test:live passed against the live site');
      expect(html).not.toContain('<pre');
      expect(html).toContain('While your script test:live ran, macOS was told');
      expect(html).toContain('"com.example.sync" is now marked as switched off.');
    });
  });
});
