import { describe, expect, it, vi } from 'vitest';
import { menuItems } from './menu';

const none = { show: () => {}, login: () => {}, quit: () => {} };
const words = (helm: number, login: boolean | null = null) =>
  menuItems({ helm, login }, none).map((item) => item.label ?? item.type);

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

  it('leaves the start at login out where GritShip cannot offer it', () => {
    expect(words(0, null)).not.toContain('Start GritShip when I log in');
    expect(words(0, false)).toContain('Start GritShip when I log in');
  });
});
