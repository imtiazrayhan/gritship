// The part of the screen for the services, drawn as text without a window. What its sentences say
// is tested in serving.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Services as Known } from '../../shared/services';
import { Services } from './Services';
import { ABOUT, LOST, measures, sameAddress, SPEED, unconnected } from './serving';

const drawn = (
  on: Partial<Known> = {},
  {
    repo = true,
    page = 'https://www.thing.example/app' as string | null,
    released = false,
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
      released={released}
      connected={connected}
      doing={doing}
      said={said}
      turn={() => {}}
      time={() => {}}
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
        for (const text of SAYS[what]) expect(part).toContain(text);
        // The other switches stay as they are.
        expect(html.match(/aria-checked="true"/g) ?? []).toHaveLength(on ? 1 : 0);
      }
    }
  });

  it('cannot be turned twice at once, and says at the switch itself why a turn did not work', () => {
    expect(drawn()).not.toContain('disabled');
    // The three switches, and the field for the address of the live page.
    expect(drawn({}, { doing: true }).match(/disabled/g)).toHaveLength(4);

    const broke = parts(drawn({}, { said: { at: 'gmail', text: 'It broke.' } }));
    expect(broke.gmail).toContain('<p class="note problem">It broke.</p>');
    expect(broke.github).not.toContain('It broke.');
    // Next to the field that it can be about, and not below the paragraphs.
    const { speed } = parts(drawn({}, { said: { at: 'speed', text: 'It broke.' } }));
    expect(speed?.indexOf('id="page"')).toBeLessThan(speed?.indexOf('It broke.') ?? 0);
    expect(speed?.indexOf('It broke.')).toBeLessThan(speed?.indexOf(SPEED[0] ?? '') ?? 0);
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

  /** The switch and the field of page speed. */
  const speedOf = (...given: Parameters<typeof drawn>) => {
    const { speed } = parts(drawn(...given));
    const one = (tag: RegExp) => tag.exec(speed ?? '')?.[0] ?? null;
    return {
      speed,
      button: one(/<button[^>]*role="switch"[^>]*>/),
      field: one(/<input[^>]*>/),
      note: one(/<p class="note">[^<]*<\/p>/),
    };
  };
  const page = 'https://www.thing.example/app';

  it('names the site that is measured for a website, with no field for another address', () => {
    const { speed, button, field, note } = speedOf({}, { repo: false, page });

    expect(speed).toContain(measures(page));
    expect(button).not.toContain('disabled');
    expect(field).toBeNull();
    expect(note).toBeNull();
  });

  it('has a field for the address of the live page of a repo, and goes on only with one', () => {
    const none = speedOf({}, { page: null });
    expect(none.speed).toContain('<label for="page">The live page of the product</label>');
    expect(none.field).toContain('value=""');
    expect(none.field).not.toContain('disabled');
    expect(none.button).toContain('disabled');
    // The two others need no live page.
    const { github, gmail } = parts(drawn({}, { page: null }));
    expect(`${github}${gmail}`).not.toContain('disabled');

    // One that was named before, here or for the release, is in the field.
    const named = speedOf({}, { page });
    expect(named.field).toContain(`value="${page}"`);
    expect(named.field).not.toContain('disabled');
    expect(named.button).not.toContain('disabled');
    expect(named.note).toBe(`<p class="note">${sameAddress(false)}</p>`);
  });

  it('closes the field while page speed is on, and says how to change the address', () => {
    const { button, field, note } = speedOf({ speed: true }, { page });

    expect(field).toContain(`value="${page}"`);
    expect(field).toContain('disabled');
    expect(button).not.toContain('disabled');
    expect(note).toBe(`<p class="note">${sameAddress(true)}</p>`);
  });

  it('shows the address and closes the field while the release is on, and the switch still turns', () => {
    for (const speed of [false, true]) {
      const { button, field, note } = speedOf({ speed }, { page, released: true });

      expect(field).toContain(`value="${page}"`);
      expect(field).toContain('disabled');
      expect(button).not.toContain('disabled');
      expect(note).toBe(`<p class="note">${sameAddress(true)}</p>`);
    }
  });

  it('needs a saved page while releases are on, but still lets page speed go off', () => {
    const missing = { page: null, released: true };
    const off = speedOf({}, missing);
    expect(off.field).toContain('disabled');
    expect(off.button).toContain('disabled');
    expect(off.speed).toContain('Settings → Project');
    expect(off.speed).toContain('Live website URL');

    const on = speedOf({ speed: true }, missing);
    expect(on.button).not.toContain('disabled');
    expect(on.speed).toContain('Settings → Project');
    expect(on.speed).not.toContain('Turn this switch off');
  });

  it('says so when the address is gone while page speed is on, and lets it go off', () => {
    const { speed, button } = speedOf({ speed: true }, { page: null });

    expect(speed).toContain(`<p class="note problem">${LOST}</p>`);
    expect(button).not.toContain('disabled');
    for (const more of [{ page }, { page, repo: false }]) {
      expect(speedOf({ speed: true }, more).speed).not.toContain(LOST);
    }
    expect(speedOf({}, { page: null }).speed).not.toContain(LOST);
  });
});
