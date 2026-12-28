import { expect, it } from 'vitest';
import { helm, screen, task } from './agentsFixture';
import { question } from './starting';

it('warns about releases without a live check or rollback in the Start the work banner', () => {
  const { facts } = screen().state;
  const asked = question({
    ...facts,
    board: { ...facts.board!, tasks: [task(3)] },
    helm: { ...helm, asks: true },
    release: { on: true, url: null },
  });

  expect(asked?.lines.at(-1)?.text).toBe(
    'Eligible changes can reach the main branch automatically without a live check or rollback.',
  );
});
