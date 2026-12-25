// The part of the screen for GitHub, drawn as text without a window. What its sentences say is
// tested in serving.test.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Services } from './Services';
import { ABOUT } from './serving';

const drawn = (github: boolean, { doing = false, said = null as string | null } = {}) =>
  renderToStaticMarkup(
    <Services services={{ github, gmail: false }} doing={doing} said={said} turn={() => {}} />,
  );

describe('Services', () => {
  it('shows how the switch stands, and says what it does before it is turned on and after', () => {
    for (const on of [false, true]) {
      const html = drawn(on);

      expect(html).toContain(`role="switch" class="switch" aria-checked="${on}"`);
      expect(html).toContain('aria-label="GritShip reads this repo on GitHub for your agents"');
      expect(html).toContain(`>${on ? 'On' : 'Off'}</span>`);
      for (const text of ABOUT) expect(html).toContain(text);
    }
  });

  it('cannot be turned twice at once, and says why a turn did not work', () => {
    expect(drawn(false)).not.toContain('disabled');
    expect(drawn(false, { doing: true })).toContain('disabled');
    expect(drawn(false, { said: 'It broke.' })).toContain('<p class="note problem">It broke.</p>');
  });
});
