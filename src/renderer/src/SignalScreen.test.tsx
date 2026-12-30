// The screen of Signal, as text without a window: its numbers, its switch, and what it says in the
// open. The button is tested in Reach.test.tsx, the list of runs in AgentScreen.test.tsx, and what
// the sentences say in signaling.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Signal } from '../../shared/signal';
import type { Desk, State } from './desk';
import { SignalScreen } from './SignalScreen';

const ai = { claude: { ready: true }, models: { board: ['a-model'] } } as AiState;
const at = '2026-12-25T10:02:00.000Z';
const signal: Signal = {
  drafts: [],
  last: { ok: true, at, by: 'claude', added: 3, left: 0, summary: 'Three sites.' },
  running: false,
  room: 20,
  readable: true,
  limits: { day: 20, waiting: 40 },
};
const helm = {
  on: true,
  signal: { on: true, next: { ok: true, at: null } },
  forge: { on: false },
  pace: { signal: 6, drafts: 20 },
};
const log = [
  { did: 'sought', who: 'signal', at, ran: signal.last },
  { did: 'ran', who: 'radar', at, ran: { ok: true, added: 0, summary: 'Of Radar.' } },
];

const drawn = (known: object = {}, more: object = {}) =>
  renderToStaticMarkup(
    <SignalScreen
      desk={{ project: { name: 'thing', repo: null }, acts: {} } as unknown as Desk}
      state={
        {
          facts: { signal, helm, log, forge: { task: null, step: null }, ...known },
          doing: {},
          said: {},
          posted: {},
          ...more,
        } as unknown as State
      }
      ai={ai}
    />,
  );
/** What stands above the numbers, where it is seen at once. */
const open = (html: string) =>
  [
    ...(/<\/header><div class="told"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? '').matchAll(
      /<p class="([^"]*)">([^<]*)/g,
    ),
  ].map(([, look, text]) => [look, text]);

describe('the screen of Signal', () => {
  it('distinguishes manual drafts from verified scheduled sends when a sender is selected', () => {
    const html = drawn({
      helm: { ...helm, autonomy: { sender: { address: 'owner@example.org' } } },
    });
    expect(html).toContain(
      'up to 5 new emails a day from owner@example.org after checking the address and quotation',
    );
    expect(html).toContain('Manual runs only draft emails.');
    expect(html).not.toContain('A run sends nothing');
    expect(html).not.toContain('No email is sent by this');
    expect(html).not.toContain('fewer than 20 drafts wait');
    expect(html).toContain('Drafts without confirmation wait for your review.');
    expect(html).toContain('Manual runs stop at 40');
  });

  it('has its numbers, its runs and one filled button', () => {
    const html = drawn();

    expect(html).toMatch(/<dt>Drafts waiting for you<\/dt><dd class="number">0<span> of 40</);
    expect(html).toMatch(/<dt>Written today<\/dt><dd class="number">0<span> of 20</);
    expect(html).toContain('Run every 6 hours');
    expect(html).toContain('fewer than 20 drafts wait');
    expect(html).toContain('Three sites.');
    expect(html).not.toContain('Of Radar.');
    expect(html.match(/class="button primary"[^>]*>[^<]*/g)).toEqual([
      'class="button primary">Run Signal now',
    ]);
  });

  it('has the switch with which Helm starts Signal, once the app said how it stands', () => {
    expect(drawn()).toMatch(
      /aria-checked="true" aria-label="Helm has Signal run for this project by itself"/,
    );
    expect(drawn({ helm: null })).not.toContain('role="switch"');
    expect(drawn({}, { doing: { helm: 'signal' } })).toMatch(/role="switch"[^>]*disabled=""/);
  });

  it('says beside the switch why it was not turned, and no other word about Helm', () => {
    const said = (problem: boolean) => ({
      said: { helm: { text: 'It was not turned.', problem } },
    });

    expect(drawn({}, said(true))).toContain('<p class="note problem">It was not turned.</p>');
    expect(drawn({}, said(false))).not.toContain('It was not turned.');
  });

  it('says in the open only what the user must know now', () => {
    expect(open(drawn())).toEqual([]);
    // The rest can be opened.
    expect(drawn()).toMatch(/<details.*A run sends nothing, and nobody is proposed twice\./);
    expect(drawn()).toContain('<summary>About the last run and the next one</summary>');

    expect(open(drawn({ board: { running: true } }))).toEqual([
      ['note', expect.stringContaining('Signal waits while Radar is at work')],
    ]);
    expect(open(drawn({ signal: { ...signal, running: true } }))).toEqual([
      ['note', expect.stringContaining('Signal is at work.')],
    ]);
    expect(open(drawn({}, { said: { signal: 'That did not work.' } }))).toEqual([
      ['note problem', 'That did not work.'],
    ]);
    expect(open(drawn({ log: null }, { said: { log: 'No log.' } }))).toEqual([
      ['note problem', 'No log.'],
    ]);
  });

  it('shows what the first run will do in place of an empty history, keeping errors at the top', () => {
    const fresh = { log: [], signal: { ...signal, last: null } };
    const html = drawn(fresh, { said: { signal: 'Try again.' } });
    expect(open(html)).toEqual([['note problem', 'Try again.']]);
    expect(html).toMatch(/Numbers.*Before the first run.*A run sends nothing/);
    expect(html).toContain('up to three emails');
    expect(html).not.toContain('Latest runs');
    expect(drawn({ ...fresh, signal: { ...fresh.signal, running: true } })).not.toContain(
      'Before the first run',
    );
  });

  it('counts nothing before the app said what is known', () => {
    expect(drawn({ signal: null })).not.toContain('Numbers');
    expect(drawn({ signal: null })).toMatch(/<h1[^>]*>.*Signal<\/h1>/);
  });
});
