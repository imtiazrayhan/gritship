import { expect, it } from 'vitest';
import { target } from './project';

it('reads a GitHub SSH URL with port 22 like the same URL without a port', () => {
  expect(target('ssh://git@github.com:22/Owner/repo.git')).toEqual(
    target('ssh://git@github.com/Owner/repo.git'),
  );
});
