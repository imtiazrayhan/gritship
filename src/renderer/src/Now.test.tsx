// The line that says what an agent does now, as text without a window.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Acting } from '../../shared/acting';
import type { State } from './desk';
import { Now } from './Now';

const state = (acting?: Acting) =>
  ({ facts: { forge: { task: null, step: null } }, doing: {}, acting }) as unknown as State;
const text = (html: string) => html.replace(/<[^>]*>/g, '');

describe('Now', () => {
  it('draws one sentence for each agent, with the file as machine text', () => {
    const html = renderToStaticMarkup(
      <Now
        state={state({
          forge: { does: 'reads', on: 'src/a.ts' },
          radar: { does: 'searches', on: null },
        })}
      />,
    );

    expect(html).toContain('<p class="note">Radar searches the files.</p>');
    expect(html).toContain('<code>src/a.ts</code>');
    expect(text(html)).toBe('Radar searches the files.Forge reads src/a.ts.');
    // It changes several times a second, so a screen reader does not read it aloud.
    expect(html).toContain('aria-live="off"');
  });

  it('draws the line of one agent alone', () => {
    const acting: Acting = {
      forge: { does: 'edits', on: 'src/a.ts' },
      radar: { does: 'reads', on: 'README.md' },
    };

    expect(text(renderToStaticMarkup(<Now state={state(acting)} only="forge" />))).toBe(
      'Forge edits src/a.ts.',
    );
  });

  it('draws nothing while no tool says anything', () => {
    expect(renderToStaticMarkup(<Now state={state()} />)).toBe('');
    expect(
      renderToStaticMarkup(
        <Now state={state({ radar: { does: 'reads', on: 'a' } })} only="forge" />,
      ),
    ).toBe('');
  });

  it('shows a name that holds markup as text', () => {
    const html = renderToStaticMarkup(
      <Now state={state({ forge: { does: 'reads', on: '<img src=x onerror=alert(1)>.md' } })} />,
    );

    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
