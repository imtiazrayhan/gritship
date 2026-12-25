// The part of the screen for the services, drawn as text without a window. What its sentences say
// is tested in serving.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Services as Known } from '../../shared/services';
import { Services } from './Services';
import { ABOUT, measures, SPEED, unconnected, unnamed } from './serving';

const drawn = (
  on: Partial<Known> = {},
  {
    repo = true,
    page = 'https://www.thing.example/app' as string | null,
    connected = true,
    doing = false,
    said = null as { at: keyof Known; text: string } | null,
  } = {},
) =>
  renderToStaticMarkup(
    <Services
      services={{ github: false, gmail: false, speed: false, ...on }}
      repo={repo}
      page={page}
      connected={connected}
      doing={doing}
      said={said}
      turn={() => {}}
    />,
  ).replaceAll('&quot;', '"');
/** The three parts of the screen, or null for one that is not there. */
const parts = (html: string) => {
  const part = (name: string) =>
    new RegExp(`<section[^>]*aria-label="${name}">.*?</section>`).exec(html)?.[0] ?? null;
  return { github: part('GitHub'), gmail: part('Gmail'), speed: part('Page speed') };
};
const SAYS = { ...ABOUT, speed: SPEED };
const LABELS: Record<keyof Known, string> = {
  github: 'GritShip reads this repo on GitHub for your agents',
  gmail: 'GritShip reads the mails that name this product for agents of your own',
  speed: 'GritShip measures how fast the live page of this product loads, for Radar',
};

describe('Services', () => {
  it('shows how each switch stands, and says what it does before it is turned on and after', () => {
    for (const what of ['github', 'gmail', 'speed'] as const) {
      for (const on of [false, true]) {
        const html = drawn({ [what]: on });
        const part = parts(html)[what];

        expect(part).toContain(`role="switch" class="switch" aria-checked="${on}"`);
        expect(part).toContain(`aria-label="${LABELS[what]}"`);
        expect(part).toContain(`>${on ? 'On' : 'Off'}</span>`);
        for (const text of SAYS[what]) expect(part).toContain(text);
        // The other switches stay as they are.
        expect(html.match(/aria-checked="true"/g) ?? []).toHaveLength(on ? 1 : 0);
      }
    }
  });

  it('cannot be turned twice at once, and says at the switch itself why a turn did not work', () => {
    expect(drawn()).not.toContain('disabled');
    expect(drawn({}, { doing: true }).match(/disabled/g)).toHaveLength(3);

    const broke = parts(drawn({}, { said: { at: 'gmail', text: 'It broke.' } }));
    expect(broke.gmail).toContain('<p class="note problem">It broke.</p>');
    expect(broke.github).not.toContain('It broke.');
  });

  it('has GitHub only for a project with a repo, and the two others for every one', () => {
    const { github, gmail, speed } = parts(drawn({}, { repo: false }));

    expect(github).toBeNull();
    expect(gmail).toContain('role="switch"');
    expect(speed).toContain('role="switch"');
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

  it('names the page that is measured, for a repo and for a website', () => {
    const page = 'https://www.thing.example/app';

    for (const repo of [true, false]) {
      const { speed } = parts(drawn({}, { repo, page }));
      expect(speed).toContain(measures(page, repo));
      expect(speed).not.toContain('disabled');
    }
  });

  it('lets page speed go on only while the live page is known, says how to name it, and always lets it go off', () => {
    const off = parts(drawn({}, { page: null }));
    expect(off.speed).toMatch(/role="switch"[^>]*disabled/);
    expect(off.speed).toContain(`<p class="note">${unnamed(false)}</p>`);
    expect(off.speed).not.toContain('The live page is');
    // The two others need no live page.
    expect(`${off.github}${off.gmail}`).not.toContain('disabled');

    const on = parts(drawn({ speed: true }, { page: null }));
    expect(on.speed).not.toContain('disabled');
    expect(on.speed).toContain(`<p class="note problem">${unnamed(true)}</p>`);
  });
});
