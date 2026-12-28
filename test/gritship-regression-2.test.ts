import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('docs .built done styling regression', () => {
  it('styles completed .built items with a filled --ok dot', () => {
    const css = fs.readFileSync(new URL('../site/docs/docs.css', import.meta.url), 'utf8');
    const body = css.match(/\.built\s+li\.done::before\s*\{([^}]*)\}/)?.[1] ?? '';
    expect({
      background: /background:\s*var\(--ok\)/.test(body),
      boxShadow: /box-shadow:\s*none/.test(body),
    }).toEqual({ background: true, boxShadow: true });
  });
});
