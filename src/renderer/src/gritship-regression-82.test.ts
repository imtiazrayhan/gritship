import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { screen } from './agentsFixture';
import { does, drawn, part, reset } from './pressFixture';
import { SettingsScreen } from './SettingsScreen';

vi.mock('react', async (real) => (await import('./pressFixture')).holding(await real()));
vi.mock('react/jsx-dev-runtime', async (real) =>
  (await import('./pressFixture')).keeping(await real()),
);
beforeEach(reset);

it('protects an unsaved product brief from Read again', async () => {
  const props = screen({ helm: null });
  const { facts } = props.state;
  const found = { ...facts.profile!.found!, about: 'A newsletter archive.' };
  facts.profile = { found };
  props.desk.acts.correct = ({ about, audience, brief }) => {
    facts.profile = { found: { ...found, about, audience, brief, corrected: true } };
  };
  const refreshed = 'A searchable archive.';
  props.desk.acts.read = () => {
    // A new reading carries over only the brief that reached the saved profile.
    const brief = facts.profile!.found!.brief;
    facts.profile = { found: { ...found, about: refreshed, brief } };
  };
  const page = createElement(SettingsScreen, props);
  const workflow = () => part('textarea', ({ id }) => id === 'brief-workflow');
  const again = () => part('button', ({ children }) => children === 'Read again');
  const guidance = 'Choose “Save changes” before reading again.';
  const value = 'Choose a newsletter';
  const initial = drawn(page);
  const initiallyDisabled = again().disabled;
  await does(workflow(), 'onChange', value);
  drawn(page);

  // Only enabled buttons dispatch clicks. A new profile takes two drawings in this fixture.
  const button = again();
  if (!button.disabled) {
    await does(button, 'onClick');
    drawn(page);
  }
  const pending = drawn(page);
  const draft = workflow().value;

  if (!part('button', ({ children }) => children === 'Save changes').disabled) {
    await does(
      part('form', ({ className }) => className === 'words'),
      'onSubmit',
    );
    drawn(page);
  }
  const saved = drawn(page);
  const afterSave = again();
  if (!afterSave.disabled) {
    await does(afterSave, 'onClick');
    drawn(page);
  }
  drawn(page);
  const about = part('textarea', ({ id }) => id === 'about').value;
  expect({
    initial: { disabled: initiallyDisabled, guidance: initial.includes(guidance) },
    pending: { draft, disabled: button.disabled, guidance: pending.includes(guidance) },
    saved: { disabled: afterSave.disabled, guidance: saved.includes(guidance) },
    reread: { about, workflow: workflow().value },
  }).toEqual({
    initial: { disabled: false, guidance: false },
    pending: { draft: value, disabled: true, guidance: true },
    saved: { disabled: false, guidance: false },
    reread: { about: refreshed, workflow: value },
  });
});
