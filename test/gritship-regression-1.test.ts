import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

function topLevelRules(css: string): Map<string, Map<string, string>> {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = new Map<string, Map<string, string>>();
  let depth = 0;
  let start = 0;
  let selector = '';

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      if (depth === 0) {
        selector = clean.slice(start, i).trim();
        start = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        if (selector && !selector.startsWith('@')) {
          const body = clean.slice(start, i);
          for (const raw of selector.split(',')) {
            const key = raw.trim().replace(/\s+/g, ' ');
            if (!key) continue;
            const decls = rules.get(key) ?? new Map<string, string>();
            for (const part of body.split(';')) {
              const colon = part.indexOf(':');
              if (colon === -1) continue;
              const prop = part.slice(0, colon).trim().toLowerCase();
              const value = part.slice(colon + 1).trim();
              if (prop) decls.set(prop, value);
            }
            rules.set(key, decls);
          }
        }
        start = i + 1;
      }
    }
  }
  return rules;
}

describe('site/index.html stretched-link cards', () => {
  it('elevates inline paragraph links above the card heading overlay', () => {
    const html = fs.readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];
    const css = styles.map((match) => match[1] ?? '').join('\n');
    const rules = topLevelRules(css);

    const problems = ['feats', 'flow'].flatMap((group) => {
      const overlay = rules.get(`.${group} h3 a::before`);
      const inline = rules.get(`.${group} p a`);
      const parsedOverlayZ = Number(overlay?.get('z-index') ?? '0');
      const overlayZ = Number.isNaN(parsedOverlayZ) ? 0 : parsedOverlayZ;
      const inlineZ = Number(inline?.get('z-index') ?? '0');
      const errors: string[] = [];

      if (overlay?.get('position') !== 'absolute' || overlay?.get('inset') !== '0') {
        errors.push(`.${group} h3 a::before must remain a full-card stretched-link overlay`);
      }
      if (inline?.get('position') !== 'relative' || !(inlineZ > overlayZ)) {
        errors.push(`.${group} p a must sit above .${group} h3 a::before`);
      }
      return errors;
    });

    expect(problems).toEqual([]);
  });
});
