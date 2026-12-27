// Which key press asks for what, on the keyboards that the users of a Mac have.
import { describe, expect, it } from 'vitest';
import { meant, type Press } from './keys';

const project = { name: 'my shop', repo: 'https://github.com/o/shop' };
const website = { name: 'site', repo: null };
/** A key with ⌘: what it types, and its place on the keyboard as an American one names it. */
const press = (key: string, code: string, more: Partial<Press> = {}): Press => ({
  key,
  code,
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...more,
});
const asks = (key: string, code: string, more?: Partial<Press>) =>
  meant(press(key, code, more), false, project);

describe('the keys of the app', () => {
  it('open the palette, the preferences and the screens of the project', () => {
    expect(asks('k', 'KeyK')).toBe('palette');
    expect(asks(',', 'Comma')).toBe('#/preferences');
    expect(asks('n', 'KeyN')).toBe('#/p/my%20shop/tasks/new');
    expect(['1', '2', '3', '4', '5', '6'].map((key) => asks(key, `Digit${key}`))).toEqual([
      '#/p/my%20shop',
      '#/p/my%20shop/tasks',
      '#/p/my%20shop/changes',
      '#/p/my%20shop/drafts',
      '#/p/my%20shop/activity',
      null,
    ]);
  });

  it('are the same on a keyboard that types a digit only with Shift', () => {
    // French: the row of the digits types these.
    expect(asks('&', 'Digit1')).toBe('#/p/my%20shop');
    expect(asks('é', 'Digit2')).toBe('#/p/my%20shop/tasks');
    expect(asks('2', 'Digit2', { shiftKey: true })).toBe('#/p/my%20shop/tasks');
    // On an American one, Shift makes another key of it.
    expect(asks('@', 'Digit2', { shiftKey: true })).toBeNull();
  });

  it('go by the letter that a key types, and by its place only where it types no Latin one', () => {
    // Dvorak: K stands where V is on an American keyboard, and T where K is.
    expect(asks('k', 'KeyV')).toBe('palette');
    expect(asks('t', 'KeyK')).toBeNull();
    // Russian and Greek.
    expect(asks('л', 'KeyK')).toBe('palette');
    expect(asks('ν', 'KeyN')).toBe('#/p/my%20shop/tasks/new');
    expect(asks('б', 'Comma')).toBe('#/preferences');
    // French has the comma at another place, and types a semicolon here.
    expect(asks(',', 'KeyM')).toBe('#/preferences');
    expect(asks(';', 'Comma')).toBeNull();
    // A key that types no letter has a name in place of one.
    expect(asks('Dead', 'KeyN')).toBeNull();
    expect(asks('Meta', 'MetaLeft')).toBeNull();
  });

  it('leave what a field of a Mac app does with a key alone', () => {
    // Control and K delete to the end of the line, and Control and N go one line down.
    expect(asks('k', 'KeyK', { metaKey: false, ctrlKey: true })).toBeNull();
    expect(asks('n', 'KeyN', { metaKey: false, ctrlKey: true })).toBeNull();
    expect(asks('k', 'KeyK', { metaKey: false })).toBeNull();
    expect(asks('k', 'KeyK', { altKey: true })).toBeNull();
    // While the user types, only the ways out of any place count.
    expect(meant(press('1', 'Digit1'), true, project)).toBeNull();
    expect(meant(press('n', 'KeyN'), true, project)).toBeNull();
    expect(meant(press('k', 'KeyK'), true, project)).toBe('palette');
    expect(meant(press(',', 'Comma'), true, project)).toBe('#/preferences');
  });

  it('open no screen that is not there', () => {
    expect(meant(press('1', 'Digit1'), false, null)).toBeNull();
    expect(meant(press('k', 'KeyK'), false, null)).toBe('palette');
    expect(meant(press('3', 'Digit3'), false, website)).toBeNull();
    expect(meant(press('4', 'Digit4'), false, website)).toBe('#/p/site/drafts');
  });
});
