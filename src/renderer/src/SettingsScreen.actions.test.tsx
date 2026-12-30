import { beforeEach, expect, it, vi } from 'vitest';
import type { Profile } from '../../shared/profile';
import { screen } from './agentsFixture';
import { does, drawn, part, press, reset } from './pressFixture';
import { AGAIN } from './reading';
import { SettingsScreen } from './SettingsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(reset);

const guidance = 'Choose “Save changes” before reading again.';
const again = () => part('button', ({ children }) => children === 'Read again');
const save = () => part('button', ({ children }) => children === 'Save changes');

const consent = () => part('input', ({ type }) => type === 'checkbox');
const setConsent = (checked: boolean) => {
  const { onChange } = consent();
  if (typeof onChange !== 'function') throw new Error('Missing research checkbox handler');
  onChange({ target: { checked } });
};

it('blocks reading when research is enabled with a blank topic and allows undo', () => {
  const props = screen({ helm: null });
  const found = props.state.facts.profile!.found!;
  props.state.facts.profile = {
    found: { ...found, about: 'A newsletter archive.', typeOverride: 'publishing' },
  };
  const page = <SettingsScreen {...props} />;
  expect(drawn(page)).not.toContain(guidance);
  expect(again().disabled).toBe(false);
  expect(consent().checked).toBe(false);

  setConsent(true);
  expect(drawn(page)).toContain(guidance);
  expect(consent().checked).toBe(true);
  expect(part('input', ({ id }) => id === 'public-topic').value).toBe('');
  expect(again().disabled).toBe(true);

  setConsent(false);
  expect(drawn(page)).not.toContain(guidance);
  expect(again().disabled).toBe(false);
});

it.each([
  {
    field: 'workflow',
    control: () => part('textarea', ({ id }) => id === 'brief-workflow'),
    value: 'Choose a newsletter',
    edit: { brief: { workflow: 'Choose a newsletter' } },
  },
  {
    field: 'project type',
    control: () => part('select', ({ id }) => id === 'project-type'),
    value: 'saas',
    edit: { typeOverride: 'saas' as const },
  },
  {
    field: 'research topic',
    control: () => part('input', ({ id }) => id === 'public-topic'),
    value: 'Newsletter engagement',
    edit: { research: 'Newsletter engagement' },
  },
  {
    field: 'research consent',
    control: consent,
    value: false,
    edit: { research: '' },
  },
])('keeps the $field edit through saving and reading again', async ({ control, value, edit }) => {
  const { desk, state, ai } = screen({ helm: null });
  const words = { about: 'A newsletter archive.', audience: 'Subscribers.' };
  const found: Profile = {
    ...state.facts.profile!.found!,
    ...words,
    typeOverride: 'publishing',
    research: 'Visitor counts',
  };
  state.facts.profile = { found };
  desk.acts.correct = vi.fn();
  desk.acts.read = vi.fn();
  const draw = () => drawn(<SettingsScreen desk={desk} state={state} ai={ai} />);
  const current = () => (value === false ? control().checked : control().value);

  expect(draw()).not.toContain(guidance);
  expect(again().disabled).toBe(false);
  expect(control().disabled).toBe(false);
  if (typeof value === 'boolean') {
    expect(control().checked).toBe(true);
    setConsent(value);
  } else {
    await does(control(), 'onChange', value);
  }
  expect(draw()).toContain(guidance);
  expect(again().disabled).toBe(true);
  expect(current()).toBe(value);
  expect(save().disabled).toBe(false);
  await does(
    part('form', ({ className }) => className === 'words'),
    'onSubmit',
  );
  expect(desk.acts.correct).toHaveBeenCalledExactlyOnceWith({ ...words, ...edit });

  const saved: Profile = { ...found, ...edit, corrected: true };
  if (!saved.research || saved.typeOverride !== 'publishing') delete saved.research;
  state.facts.profile = { found: saved };
  // The fixture applies a new profile's state setters on the next drawing.
  draw();
  const html = draw();
  expect(html).not.toContain(guidance);
  expect(html).toContain(AGAIN);
  expect(again().disabled).toBe(false);
  expect(current()).toBe(value);

  await press('Read again');
  expect(desk.acts.read).toHaveBeenCalledTimes(1);
  state.doing.read = 'read';
  draw();
  expect(control().disabled).toBe(true);

  delete state.doing.read;
  const about = 'A searchable archive.';
  state.facts.profile = { found: { ...saved, about, corrected: false } };
  draw();
  expect(draw()).not.toContain(guidance);
  expect(part('textarea', ({ id }) => id === 'about').value).toBe(about);
  expect(current()).toBe(value);
  expect(again().disabled).toBe(false);
});
