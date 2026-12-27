import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { appMenu, menuItems, textMenu, type Clicked } from './menu';

const none = { show: () => {}, login: () => {}, quit: () => {} };
const words = (helm: number) =>
  menuItems({ helm, login: null }, none).map((item) => item.label ?? item.type);

describe('the menu of the icon in the menu bar', () => {
  it('opens the window, says for how many projects Helm is on, and quits', () => {
    expect(words(2)).toEqual([
      'Open GritShip',
      'Helm is on for 2 projects',
      'separator',
      'Quit GritShip',
    ]);
  });

  it('says how many projects in words that fit the number', () => {
    expect(words(0)).toContain('Helm is on for no project');
    expect(words(1)).toContain('Helm is on for one project');
    expect(words(12)).toContain('Helm is on for 12 projects');
  });

  it('has a line about Helm that cannot be clicked', () => {
    const [, line] = menuItems({ helm: 1, login: null }, none);

    expect(line).toEqual({ label: 'Helm is on for one project', enabled: false });
  });

  it('does what an item says', () => {
    const does = { show: vi.fn(), login: vi.fn(), quit: vi.fn() };
    const items = menuItems({ helm: 0, login: null }, does);
    const click = (label: string) => {
      const item = items.find((one) => one.label === label);
      (item?.click as (() => void) | undefined)?.();
    };

    click('Open GritShip');
    expect(does.show).toHaveBeenCalledOnce();
    expect(does.quit).not.toHaveBeenCalled();
    click('Quit GritShip');
    expect(does.quit).toHaveBeenCalledOnce();
  });

  it('has a tick for the start at login', () => {
    const login = (on: boolean) =>
      menuItems({ helm: 0, login: on }, none).find((item) => item.type === 'checkbox');

    expect(login(true)).toMatchObject({ label: 'Start GritShip when I log in', checked: true });
    expect(login(false)).toMatchObject({ label: 'Start GritShip when I log in', checked: false });
  });

  it('turns the start at login the other way with a click', () => {
    const turned = (on: boolean) => {
      const login = vi.fn();
      const item = menuItems({ helm: 0, login: on }, { ...none, login }).find(
        (one) => one.type === 'checkbox',
      );
      (item?.click as (() => void) | undefined)?.();
      return login.mock.calls;
    };

    expect(turned(false)).toEqual([[true]]);
    expect(turned(true)).toEqual([[false]]);
  });

  it('shows active status, waiting count, project quick links, Pause all, and notifications toggle', () => {
    const openProject = vi.fn();
    const pauseAll = vi.fn();
    const notifications = vi.fn();
    const items = menuItems(
      {
        helm: 2,
        login: false,
        waiting: 3,
        working: 'Forge on gritship',
        notifications: true,
        projects: [
          { name: 'gritship', waiting: 2, working: true },
          { name: 'docs', waiting: 1, working: false },
        ],
      },
      { ...none, openProject, pauseAll, notifications },
    );

    const labels = items.map((item) => item.label ?? item.type);
    expect(labels).toContain('Active: Forge on gritship');
    expect(labels).toContain('3 items waiting for you');
    expect(labels).toContain('gritship (2 waiting, working)');
    expect(labels).toContain('docs (1 waiting)');
    expect(labels).toContain('Pause all autopilot');
    expect(labels).toContain('Desktop notifications');

    (
      items.find((i) => i.label === 'gritship (2 waiting, working)')?.click as
        (() => void) | undefined
    )?.();
    expect(openProject).toHaveBeenCalledWith('gritship');

    (items.find((i) => i.label === 'Pause all autopilot')?.click as (() => void) | undefined)?.();
    expect(pauseAll).toHaveBeenCalledOnce();

    (items.find((i) => i.label === 'Desktop notifications')?.click as (() => void) | undefined)?.();
    expect(notifications).toHaveBeenCalledWith(false);
  });

  it('leads to the AI tools while agy waits for its limits test', () => {
    const tools = vi.fn();
    const line = (untried?: boolean) =>
      menuItems({ helm: 1, login: null, untried }, { ...none, tools }).find(
        (item) => item.label === 'agy waits for its limits test',
      );

    expect(line()).toBeUndefined();
    expect(line(false)).toBeUndefined();
    (line(true)?.click as (() => void) | undefined)?.();
    expect(tools).toHaveBeenCalledOnce();
  });
});

describe('the menu at the top of the screen', () => {
  const flat = (items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] =>
    items.flatMap((item) => [item, ...(Array.isArray(item.submenu) ? flat(item.submenu) : [])]);
  const roles = (dev: boolean) => flat(appMenu(dev, { quit: () => {} })).map(({ role }) => role);

  it('checks for updates from either menu, also with the window closed', () => {
    const update = { label: 'Check for Updates…', click: vi.fn() };
    const does = { ...none, update };
    for (const items of [flat(appMenu(false, does)), menuItems({ helm: 0, login: null }, does)]) {
      const found = items.find((item) => item.label === update.label);
      (found?.click as () => void)();
    }
    expect(update.click).toHaveBeenCalledTimes(2);
    expect(flat(appMenu(true, none)).map((item) => item.label)).not.toContain(update.label);
  });

  it('has no key that loads the page again or opens the tools for developers in the app', () => {
    for (const role of ['reload', 'forceReload', 'toggleDevTools'] as const) {
      expect(roles(false)).not.toContain(role);
      expect(roles(true)).toContain(role);
    }
    // This one holds the three inside it.
    expect(roles(false)).not.toContain('viewMenu');
  });

  it('keeps what every app on a Mac has: edit, close, hide, zoom and full screen', () => {
    expect(roles(false)).toEqual(
      expect.arrayContaining(['editMenu', 'fileMenu', 'windowMenu', 'hide', 'zoomIn', 'about']),
    );
    expect(roles(false)).toContain('togglefullscreen');
  });

  it('quits through the app, which can ask first, and not through the item of macOS', () => {
    const quit = vi.fn();
    const item = flat(appMenu(false, { quit })).find((one) => one.accelerator === 'Command+Q');
    (item?.click as (() => void) | undefined)?.();

    expect(quit).toHaveBeenCalledOnce();
    expect(roles(false)).not.toContain('quit');
  });
});

describe('the menu for text', () => {
  const does = () => ({ correct: vi.fn(), learn: vi.fn() });
  const clicked = (more: Partial<Clicked> = {}): Clicked => ({
    isEditable: true,
    selectionText: '',
    misspelledWord: '',
    dictionarySuggestions: [],
    editFlags: { canCut: false, canCopy: false, canPaste: true },
    ...more,
  });

  it('has cut, copy, paste and select all in a field, each only when it can do something', () => {
    expect(textMenu(clicked(), does())).toEqual([
      { role: 'cut', enabled: false },
      { role: 'copy', enabled: false },
      { role: 'paste', enabled: true },
      { role: 'selectAll' },
    ]);
  });

  it('puts what a misspelled word could be first, and can learn the word', () => {
    const did = does();
    const items = textMenu(
      clicked({ misspelledWord: 'recieve', dictionarySuggestions: ['receive', 'relieve'] }),
      did,
    );
    const click = (label: string) =>
      (items?.find((one) => one.label === label)?.click as (() => void) | undefined)?.();

    expect(items?.slice(0, 2).map(({ label }) => label)).toEqual(['receive', 'relieve']);
    click('receive');
    expect(did.correct).toHaveBeenCalledExactlyOnceWith('receive');
    click('Learn spelling');
    expect(did.learn).toHaveBeenCalledExactlyOnceWith('recieve');
  });

  it('says so when macOS has no guess', () => {
    const items = textMenu(clicked({ misspelledWord: 'gritship' }), does());

    expect(items?.[0]).toEqual({ label: 'No guesses found', enabled: false });
  });

  it('copies text that is marked on a screen, and is not there without any', () => {
    const page = { isEditable: false };
    expect(textMenu(clicked({ ...page, selectionText: 'a task' }), does())).toEqual([
      { role: 'copy' },
    ]);
    expect(textMenu(clicked({ ...page, selectionText: ' \n' }), does())).toBeNull();
  });
});
