import { describe, expect, it, vi } from 'vitest';
import { menuItems } from './menu';

const none = { show: () => {}, quit: () => {} };
const words = (helm: number) => menuItems({ helm }, none).map((item) => item.label ?? item.type);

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
    const [, line] = menuItems({ helm: 1 }, none);

    expect(line).toEqual({ label: 'Helm is on for one project', enabled: false });
  });

  it('does what an item says', () => {
    const does = { show: vi.fn(), quit: vi.fn() };
    const items = menuItems({ helm: 0 }, does);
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
});
