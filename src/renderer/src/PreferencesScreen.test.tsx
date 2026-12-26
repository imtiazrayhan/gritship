import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AiState } from '../../shared/ai';
import { PreferencesScreen } from './PreferencesScreen';

const ai = {
  claude: { version: '2.4.1', current: true, signedIn: true, plan: 'max', said: null, ready: true },
  agy: { version: null, signedIn: null, said: null, limits: null, limitsWhy: null, ready: false },
  models: { board: ['a'], coder: ['a'], reviewer: ['a'] },
} as unknown as AiState;

describe('PreferencesScreen', () => {
  it('shows desktop notifications switch, shared Mail accounts, and AI tools link', () => {
    const html = renderToStaticMarkup(
      <PreferencesScreen
        ai={ai}
        initialPrefs={{ notifications: true }}
        initialMail={[
          {
            service: 'gmail',
            address: 'owner@example.com',
            name: 'Sam',
            added: '2026-12-25T10:00:00.000Z',
          },
        ]}
      />,
    );
    expect(html).toContain('App preferences');
    expect(html).toContain('Shared across all projects on this Mac');
    expect(html).toContain('aria-label="Enable macOS desktop notifications"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('owner@example.com');
    expect(html).toContain('href="#/tools"');
  });
});
