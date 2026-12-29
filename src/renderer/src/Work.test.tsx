// What Forge did for a task, drawn as text without a window: what it says of GitHub, and which
// button opens a page there. What the sentences say is tested in forging.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checks, Forged, Task } from '../../shared/board';
import type { Forge, Patch, Preview } from '../../shared/forge';
import type { Project } from '../../shared/project';
import { launched, pulled, shipped, watched } from './forging';
import * as page from './pressFixture';
import { to } from './route';
import { Next, Visit, Work } from './Work';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(page.reset);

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

/** What the task screen draws of Forge as HTML: the button of its head, and then the parts. */
const drawn = (forged: Forged, step: Forge['step'] = null) => {
  const task = { id: 4, auto: true, forged } as Task;
  const both = { task, project, at: step ? 4 : null, stop: null, locked: false, start: () => {} };
  return renderToStaticMarkup(
    <>
      <Next {...both} push={() => {}} page={() => {}} />
      <Work
        {...both}
        step={step}
        live={null}
        script={undefined}
        check={() => {}}
        discard={() => {}}
        patch={async () => ({ ok: true, text: '', cut: false })}
      />
    </>,
  ).replaceAll('&quot;', '"');
};
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)</g)].map(([, on]) => on);

describe('Next and Work', () => {
  it('identifies the failed workflow step', () => {
    const checks = {
      ran: true,
      at,
      left: [],
      steps: [{ name: 'build', ok: true, out: null, secs: 1 }],
      workflow: { status: 'failed', step: 3 },
    };
    expect(drawn(change({ checks }))).toContain('Browser workflow failed at step 3.');
  });
  it('links a related defect and distinguishes an unfinished search from a completed one', () => {
    const checks = {
      ran: true,
      at,
      steps: [{ name: 'test', ok: true, secs: 1, out: null }],
      left: [],
    };
    const prevention = {
      at,
      symbol: 'seatCount',
      cause: 'Zero was treated as missing.',
      matches: 2,
    };
    const filed = drawn(change({ checks, prevention: { ...prevention, state: 'filed', task: 8 } }));
    expect(filed).toContain(to(project.name, { on: 'task', id: 8 }));
    expect(filed).toContain('matched 2 source lines');
    expect(drawn(change({ checks, prevention: { at, state: 'incomplete' } }))).toContain(
      'could not finish',
    );
    expect(drawn(change({ checks, prevention: { ...prevention, state: 'clear' } }))).toContain(
      'no other confirmed occurrence',
    );
  });
  it('never draw the same button twice, and fill only the one of the head', () => {
    const filled = (html: string) =>
      [...html.matchAll(/<button[^>]*class="button primary"[^>]*>([^<]*)</g)].map(([, on]) => on);
    const again = ['Discard the change', 'Re-run Forge', 'Run the checks'];
    const pull = drawn(change({ opened: { ok: true, at, number: 12 } }));
    const push = drawn(change({ pushed: undefined }));

    expect(buttons(pull)).toEqual(['Open pull request 12', ...again]);
    expect(pull).toContain('Review with Sentinel');
    expect(filled(pull)).toEqual(['Open pull request 12']);
    expect(buttons(push)).toEqual(['Commit and push the branch', ...again]);
    expect(filled(push)).toEqual(['Commit and push the branch']);
    // A released change has no pull request and nothing to push, so the next thing is new work.
    const url = 'https://thing.example/';
    const released = { ok: true, at, commit: 'a'.repeat(40), base: 'main', url, test: 'held' };
    const out = drawn(change({ released }));
    expect(buttons(out)).toEqual(['Re-run Forge', 'Discard the change', 'Run the checks']);
    expect(filled(out)).toEqual(['Re-run Forge']);
    // Without a change there is one thing to do, and it is in the head.
    const none = drawn({ ok: false, at, why: 'empty', detail: null });
    expect(buttons(none)).toEqual(['Run Forge on this']);
  });
});

describe('Work', () => {
  it('does not say that Forge stopped correcting a change while it corrects it', () => {
    const steps = [{ name: 'test', ok: false, secs: 1, out: null }];
    const failed = change({
      ...{ pushed: undefined, checks: { ran: true, at, steps, left: [] } },
      fixes: { made: 1, stop: null, detail: null },
    });
    const stopped = 'Forge does not try again by itself.';
    expect(drawn(failed)).toContain(stopped);
    expect(drawn(failed, 'fix')).toContain('Forge corrects its change now.');
    expect(drawn(failed, 'fix')).not.toContain(stopped);
  });
});

describe('Visit', () => {
  const button = (preview: Preview) =>
    renderToStaticMarkup(<Visit preview={preview} visit={() => {}} />);

  it('opens a preview that is there, waits for one that is being built, and is not there without', () => {
    expect(buttons(button('ready'))).toEqual(['Open the preview']);
    expect(button('ready')).not.toContain('disabled');
    // GitHub has only the page of Vercel for the build, so the button does not promise the website.
    expect(buttons(button('build'))).toEqual(['Open the preview on Vercel']);
    expect(button('build')).not.toContain('disabled');
    expect(buttons(button('building'))).toEqual(['The preview is being built']);
    expect(button('building')).toContain('disabled');
    expect(button(null)).toBe('');
  });
});

describe('Work', () => {
  it('names the pull request, and the button opens it', () => {
    const did = change({ opened: { ok: true, at, number: 12 } });
    const html = drawn(did);

    expect(html).toContain(`<p class="note">${pulled(did)?.said}</p>`);
    expect(buttons(html)).toContain('Open pull request 12');
    expect(buttons(html)).not.toContain('Open the pull request page');
  });

  it('lists what to look at first, before the push and before the merge', () => {
    const held = [
      { stops: 'push', said: 'It changes .npmrc, which can decide how the checks run.' },
    ];
    const waits = change({ pushed: undefined, held });
    for (const did of [waits, change({ held })]) {
      const html = drawn(did);
      expect(html).toContain(
        `<p class="note">${watched(did)?.said}</p><ol class="found"><li>${held[0]?.said}</li></ol>`,
      );
    }
    expect(drawn(waits)).toContain(`<p class="note">${shipped(waits)?.said}</p>`);
    expect(buttons(drawn(waits))).toContain('Commit and push the branch');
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
        '<pre tabindex="0" aria-label="What your script printed">expected &lt;h1&gt;, got\\u{202e} nothing</pre>',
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

  it('says why a change was not revised, and not while the agent is at work on it again', () => {
    const none = change({ unrevised: { at, stop: 'same', detail: null } });

    expect(drawn(none)).toContain('Forge was asked to revise the change on');
    expect(drawn(none, 'fix')).not.toContain('Forge was asked to revise the change on');
  });

  const wired = (
    task: object,
    worker?: 'beacon',
    patch: (path: string) => Promise<Patch> = async () => ({ ok: true, text: '', cut: false }),
  ) =>
    page.drawn(
      <Work
        task={{ id: 4, auto: true, forged: change(), ...task } as Task}
        project={project}
        worker={worker}
        at={null}
        step={null}
        stop={null}
        live={null}
        script={undefined}
        locked={false}
        start={() => {}}
        check={() => {}}
        discard={() => {}}
        patch={patch}
        reveal={() => {}}
        openFolder={() => {}}
        revise={async () => true}
      />,
    );

  const toggle = (open: boolean) => {
    const row = page.part('details', (props) => !!props.onToggle);
    const onToggle = row.onToggle as (event: { currentTarget: { open: boolean } }) => void;
    onToggle({ currentTarget: { open } });
  };

  it('retries a failed comparison once while pending and keeps the resulting diff', async () => {
    let finish!: (result: Patch) => void;
    const retry = new Promise<Patch>((resolve) => {
      finish = resolve;
    });
    const patch = vi
      .fn<(path: string) => Promise<Patch>>()
      .mockResolvedValueOnce({ ok: false, why: 'failed', detail: 'busy' })
      .mockReturnValue(retry);
    const show = () => wired({}, undefined, patch);

    show();
    toggle(true);
    await Promise.resolve();
    expect(show()).toContain('git could not show this change');
    await Promise.all([page.press('Retry'), page.press('Retry')]);
    expect(show()).toContain('GritShip asks git what changed');
    toggle(false);
    toggle(true);
    expect(patch).toHaveBeenCalledTimes(2);

    finish({ ok: true, text: '@@ -1 +1 @@\n-old footer\n+new footer\n', cut: false });
    await retry;
    expect(show()).toContain('+new footer');
    toggle(false);
    toggle(true);
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it('keeps the missing folder guidance without offering to retry git', async () => {
    const patch = vi.fn(async (): Promise<Patch> => ({ ok: false, why: 'gone', detail: null }));
    wired({}, undefined, patch);
    toggle(true);
    await Promise.resolve();
    const html = wired({}, undefined, patch);
    expect(html).toContain('This change is not in its folder any more.');
    expect(buttons(html)).not.toContain('Retry');
    toggle(false);
    toggle(true);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('names the agent that made the change, also when its task became one for the other', () => {
    const all = buttons(wired({ kind: 'content' }, 'beacon'));
    expect(all).toContain('Revise with Forge');
    // To start over is work for the agent that has such tasks now.
    expect(all).toContain('Re-run Beacon');
  });

  it('shows Copy branch, Reveal in Finder, Open folder, and Revise with Forge when wired', () => {
    const html = wired({});
    expect(buttons(html)).toContain('Copy branch');
    expect(buttons(html)).toContain('Reveal in Finder');
    expect(buttons(html)).toContain('Open folder');
    expect(buttons(html)).toContain('Revise with Forge');
  });
});

it('separates model conclusions from checks and displays the most recent reading', () => {
  const review = {
    at,
    read: true,
    found: ['Fix stale state'],
    by: 'codex',
    then: 'fixed',
    detail: null,
    criteria: [{ criterion: 'Obsolete', status: 'failed', evidence: 'Previous build' }],
    again: {
      read: true,
      at,
      by: 'codex',
      found: [],
      criteria: [
        {
          criterion: 'Survives refresh',
          status: 'uncertain',
          evidence: 'The browser did not run.',
        },
      ],
    },
  };
  const html = drawn(change({ review }));
  expect(html).toContain('Reviewer assessment · 0 of 1 supported');
  expect(html).toContain('Survives refresh');
  expect(html).toContain('The browser did not run.');
  expect(html).not.toContain('Obsolete');
});
