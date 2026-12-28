import { expect, it } from 'vitest';
import { at, task } from './agentsFixture';
import { steps } from './counting';

it('shows a failed release when the live page stopped answering after restart', () => {
  const one = task(1, {
    forged: {
      ok: true,
      at: at('10:00'),
      by: 'claude',
      branch: 'b',
      folder: 'f',
      files: [{ path: 'a.ts', added: 1, removed: 0 }],
      more: 0,
      released: {
        ok: true,
        at: at('10:05'),
        commit: 'c',
        base: 'main',
        url: 'https://thing.example/',
        test: null,
        seen: { at: at('11:00'), up: false },
      },
    },
  });

  expect(steps(one, { task: null, step: null }, null)[4]).toEqual({
    name: 'Release',
    text: 'Failed',
    state: 'bad',
  });
});
