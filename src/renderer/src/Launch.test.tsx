// The release switch of a project, drawn as text without a window. What the sentences say is
// tested in forging.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Release } from '../../shared/release';
import { mandate, proof, unturned } from './forging';
import { Launch } from './Launch';
import { SAME_AS_SPEED } from './serving';

const url = 'https://thing.example/';

/** The section as HTML, with the quotes as a reader sees them. */
const drawn = (
  release: Release,
  more: { doing?: boolean; saving?: boolean; unnamed?: string } = {},
) =>
  renderToStaticMarkup(
    <Launch
      release={release}
      doing={more.doing ?? false}
      said={null}
      turn={() => {}}
      saving={more.saving ?? false}
      unnamed={more.unnamed ?? null}
      choose={() => {}}
      settings="#/p/thing/settings"
    />,
  ).replaceAll('&quot;', '"');
const field = (html: string) => /<input id="proof"[^>]*>/.exec(html)?.[0];
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]+)</g)].map(([, on]) => on);

describe('Launch', () => {
  it('shows the saved browser workflow and flags invalid steps', () => {
    expect(drawn({ on: false, url, workflow: 'open /docs\nexpect #done' })).toContain(
      'open /docs\nexpect #done</textarea>',
    );
    expect(drawn({ on: true, url, workflow: 'invalid' })).toContain('aria-invalid="true"');
  });
  it('asks for confirmation when a previous version only recorded a working URL', () => {
    expect(drawn({ on: false, url, confirm: true })).toContain('Confirm release permission');
  });

  it('says what a script of the owner is above its field, before one is named', () => {
    const release = { on: false, url: null };
    const html = drawn(release);

    for (const text of [mandate(release), ...proof(release)]) {
      expect(html).toContain(`<p class="about">${text}</p>`);
      expect(html.indexOf(text)).toBeLessThan(html.indexOf('id="proof"'));
    }
    expect(field(html)).toContain('value=""');
    expect(field(html)).not.toContain('disabled');
    expect(buttons(html)).toEqual(['Save']);
  });

  it('shows the live page that was named in either part while the switch is off, and says that it is one address', () => {
    for (const on of [false, true]) {
      const html = drawn({ on, url });

      expect(html).toContain(`aria-checked="${on}"`);
      expect(/<input id="live"[^>]*>/.exec(html)?.[0]).toContain(`value="${url}"`);
      expect(html).toContain(`<p class="note">${SAME_AS_SPEED}</p>`);
    }
  });

  it('lets the owner change the script and take it away, also while the switch is on', () => {
    const html = drawn({ on: true, url, script: 'test:live' });

    expect(field(html)).toContain('value="test:live"');
    expect(field(html)).not.toContain('disabled');
    // Nothing was typed yet, so there is nothing to save.
    expect(html).toContain('<button type="submit" class="button" disabled="">Save</button>');
    expect(html).toContain('<button type="button" class="button">Use no script</button>');
  });

  it('waits while GritShip looks at the page, and says why a name was not taken', () => {
    const html = drawn({ on: true, url, script: 'test:live' }, { doing: true });
    expect(field(html)).toContain('disabled=""');
    expect(html).toContain('disabled="">Use no script</button>');

    const no = unturned('script');
    expect(drawn({ on: true, url }, { unnamed: no })).toContain(
      `<p class="note problem">${no}</p>`,
    );
  });

  it('locks the script alone while it is saved, and does not say that GritShip looks at a page', () => {
    const release = { on: true, url, script: 'test:live' };
    const html = drawn(release, { saving: true });

    expect(field(html)).toContain('disabled=""');
    expect(html).toContain('disabled="">Use no script</button>');
    expect(html).not.toContain('GritShip looks at the page');
    expect(/<button[^>]*role="switch"[^>]*>/.exec(html)?.[0]).not.toContain('disabled');
    expect(drawn(release, { doing: true })).toContain('GritShip looks at the page');
  });
});
