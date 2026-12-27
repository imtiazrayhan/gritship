import { describe, expect, it } from 'vitest';
import type { Acting } from '../../shared/acting';
import { deeds } from './acting';
import type { State } from './desk';

const state = (acting: Acting | undefined, facts: object = {}) =>
  ({
    facts: { forge: { task: null, step: null }, ...facts },
    doing: {},
    acting,
  }) as unknown as State;

describe('deeds', () => {
  it('says what each agent does, in the order of the sidebar', () => {
    const acting: Acting = {
      forge: { does: 'edits', on: 'src/a.ts' },
      helm: { does: 'reads', on: 'README.md' },
      radar: { does: 'searches', on: null },
      signal: { does: 'opens', on: 'www.example.com' },
      beacon: { does: 'asks', on: null },
    };

    expect(deeds(state(acting))).toEqual([
      { who: 'helm', name: 'Helm', does: 'reads', on: 'README.md' },
      { who: 'radar', name: 'Radar', does: 'searches the files', on: null },
      { who: 'beacon', name: 'Beacon', does: 'searches the web', on: null },
      { who: 'forge', name: 'Forge', does: 'edits', on: 'src/a.ts' },
      { who: 'signal', name: 'Signal', does: 'opens', on: 'www.example.com' },
    ]);
  });

  it('says what one agent does alone', () => {
    const acting: Acting = {
      forge: { does: 'writes', on: 'NOTES.md' },
      radar: { does: 'reads', on: 'README.md' },
    };

    expect(deeds(state(acting), 'forge')).toEqual([
      { who: 'forge', name: 'Forge', does: 'writes', on: 'NOTES.md' },
    ]);
    expect(deeds(state(acting), 'signal')).toEqual([]);
  });

  it('calls the agent of the owner that runs by its name', () => {
    const acting: Acting = { own: { does: 'reads', on: 'pricing.md' } };
    const agents = { agents: [{ id: 3, name: 'Pricing watch', running: true }] };

    expect(deeds(state(acting, { agents }))).toEqual([
      { who: 'own', name: 'Pricing watch', does: 'reads', on: 'pricing.md' },
    ]);
    expect(deeds(state(acting))[0]?.name).toBe('Your agent');
    // With two at work nobody knows which of them it is.
    const both = [...agents.agents, { id: 4, name: 'Plain words', running: true }];
    expect(deeds(state(acting, { agents: { agents: both } }))[0]?.name).toBe('Your agent');
  });

  it('says nothing before the app said anything, and no empty name', () => {
    expect(deeds(state(undefined))).toEqual([]);
    expect(deeds(state({}))).toEqual([]);
    expect(deeds(state({ forge: { does: 'reads', on: null } }))).toEqual([
      { who: 'forge', name: 'Forge', does: 'reads a file', on: null },
    ]);
    expect(deeds(state({ forge: { does: 'opens', on: null } }))[0]?.does).toBe('opens a page');
  });
});
