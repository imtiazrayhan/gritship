// The part of the screen for the services, drawn as text without a window. What its sentences say
// is tested in serving.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Source } from '../../shared/agents';
import { Services } from './Services';
import { ABOUT, unconnected } from './serving';

const drawn = (
  on: Partial<Record<Source, boolean>> = {},
  {
    repo = true,
    connected = true,
    doing = false,
    said = null as { at: Source; text: string } | null,
  } = {},
) =>
  renderToStaticMarkup(
    <Services
      services={{ github: false, gmail: false, ...on }}
      repo={repo}
      connected={connected}
      doing={doing}
      said={said}
      turn={() => {}}
    />,
  ).replaceAll('&quot;', '"');
/** The two parts of the screen, or null for one that is not there. */
const parts = (html: string) => {
  const [, github = null] = /(<section[^>]*aria-label="GitHub">.*?<\/section>)/.exec(html) ?? [];
  const [, gmail = null] = /(<section[^>]*aria-label="Gmail">.*?<\/section>)/.exec(html) ?? [];
  return { github, gmail };
};
const LABELS: Record<Source, string> = {
  github: 'GritShip reads this repo on GitHub for your agents',
  gmail: 'GritShip reads the mails that name this product for agents of your own',
};

describe('Services', () => {
  it('shows how each switch stands, and says what it does before it is turned on and after', () => {
    for (const what of ['github', 'gmail'] as const) {
      for (const on of [false, true]) {
        const html = drawn({ [what]: on });
        const part = parts(html)[what];

        expect(part).toContain(`role="switch" class="switch" aria-checked="${on}"`);
        expect(part).toContain(`aria-label="${LABELS[what]}"`);
        expect(part).toContain(`>${on ? 'On' : 'Off'}</span>`);
        for (const text of ABOUT[what]) expect(part).toContain(text);
        // The other switch stays as it is.
        expect(html.match(/aria-checked="true"/g) ?? []).toHaveLength(on ? 1 : 0);
      }
    }
  });

  it('cannot be turned twice at once, and says at the switch itself why a turn did not work', () => {
    expect(drawn()).not.toContain('disabled');
    expect(drawn({}, { doing: true }).match(/disabled/g)).toHaveLength(2);

    const broke = parts(drawn({}, { said: { at: 'gmail', text: 'It broke.' } }));
    expect(broke.gmail).toContain('<p class="note problem">It broke.</p>');
    expect(broke.github).not.toContain('It broke.');
  });

  it('has GitHub only for a project with a repo, and Gmail for every one', () => {
    const { github, gmail } = parts(drawn({}, { repo: false }));

    expect(github).toBeNull();
    expect(gmail).toContain('role="switch"');
  });

  it('lets Gmail go on only while it is connected, says how to connect it, and always lets it go off', () => {
    const off = parts(drawn({}, { connected: false }));
    expect(off.gmail).toMatch(/role="switch"[^>]*disabled/);
    expect(off.gmail).toContain(`<p class="note">${unconnected(false)}</p>`);
    // GitHub needs no mail connection.
    expect(off.github).not.toContain('disabled');

    const on = parts(drawn({ gmail: true }, { connected: false }));
    expect(on.gmail).not.toContain('disabled');
    expect(on.gmail).toContain(`<p class="note problem">${unconnected(true)}</p>`);

    for (const gmail of [false, true]) {
      expect(drawn({ gmail })).not.toContain(unconnected(gmail));
    }
  });
});
