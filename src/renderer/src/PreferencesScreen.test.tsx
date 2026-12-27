import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiState } from '../../shared/ai';
import type { Connection } from '../../shared/mail';
import { BROKEN, KINDS } from './mailing';
import { PreferencesScreen } from './PreferencesScreen';
import { does, drawn, part, press, reset } from './pressFixture';

const effects = vi.hoisted((): (() => unknown)[] => []);
vi.mock('react', async (real) => ({
  ...(await import('./pressFixture')).holding(await real()),
  useEffect: (effect: () => unknown) => void effects.push(effect),
}));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(() => {
  reset();
  effects.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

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

  const gmail: Connection = {
    ...{ service: 'gmail', address: 'owner@example.com', name: 'Sam', added: '2026-12-25T10:00' },
    signature: 'Best,\nSam',
  };
  const screen = (
    <PreferencesScreen ai={ai} initialPrefs={{ notifications: true }} initialMail={[gmail]} />
  );

  it('says why the switch for notifications could not be saved, until the next press', async () => {
    const notifications = vi.fn(() => Promise.reject(new Error('No space is left.')));
    vi.stubGlobal('window', { gritship: { prefs: { notifications } } });
    const toggle = () => part('button', ({ role }) => role === 'switch');
    drawn(screen);
    await does(toggle(), 'onClick');
    expect(drawn(screen)).toContain(
      '<p class="note problem">That did not work: "No space is left.". Try again.</p>',
    );
    expect(toggle()['aria-checked']).toBe(true);

    notifications.mockResolvedValueOnce({ notifications: false } as never);
    await does(toggle(), 'onClick');
    expect(drawn(screen)).not.toContain('That did not work');
    expect(toggle()['aria-checked']).toBe(false);
  });

  it('follows the switch of the menu bar while it is open', async () => {
    const heard: ((project: string | null) => void)[] = [];
    const off = vi.fn();
    const known = vi.fn(() => Promise.resolve({ notifications: false }));
    const onChanged = (listener: (project: string | null) => void) => {
      heard.push(listener);
      return off;
    };
    vi.stubGlobal('window', { gritship: { prefs: { known }, events: { onChanged } } });
    const toggle = () => part('button', ({ role }) => role === 'switch');
    drawn(screen);
    const left = effects.map((effect) => effect());
    expect(toggle()['aria-checked']).toBe(true);

    // The work of a project is no change of the preferences.
    heard.forEach((hear) => hear('thing'));
    expect(known).not.toHaveBeenCalled();
    heard.forEach((hear) => hear(null));
    await new Promise((done) => setTimeout(done));
    drawn(screen);
    expect(toggle()['aria-checked']).toBe(false);

    left.forEach((leave) => typeof leave === 'function' && leave());
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('does not say that it signs in while it removes a connection or saves a signature', async () => {
    const waits = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('window', { gritship: { mail: { remove: waits, signature: waits } } });
    drawn(screen);
    await press('Remove');
    expect(drawn(screen)).not.toContain(KINDS.gmail.wait);
    await does(
      part('textarea', ({ id }) => id === 'gmail-signature'),
      'onChange',
      'Bye',
    );
    drawn(screen);
    await does(
      part('form', ({ className, autoComplete }) => className === 'words' && !autoComplete),
      'onSubmit',
    );
    expect(waits.mock.calls).toEqual([['gmail'], ['gmail', 'Bye']]);
    expect(drawn(screen)).not.toContain(KINDS.gmail.wait);
  });

  it('says in the words of the mail card that a connection could not be removed', async () => {
    const remove = () => Promise.reject(new Error("Error invoking remote method 'mail:remove'"));
    vi.stubGlobal('window', { gritship: { mail: { remove } } });
    drawn(screen);
    await press('Remove');
    expect(drawn(screen)).toContain(BROKEN);
    expect(drawn(screen)).not.toContain('remote method');
  });
});
