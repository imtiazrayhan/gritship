import { useId } from 'react';
import type { Screen } from './desk';
import { Said } from './Parts';
import { to } from './route';
import { question } from './starting';

/**
 * Non-blocking decision banner asking once whether Forge starts coding on a new project, and Beacon
 * writing where Helm has it run.
 * Users can browse tasks first without dismissing or accidentally answering with Escape.
 */
export function StartForge({ desk, state }: Pick<Screen, 'desk' | 'state'>) {
  const asked = question(state.facts);
  return asked && <Banner desk={desk} state={state} asked={asked} />;
}

function Banner({
  desk,
  state,
  asked,
}: Pick<Screen, 'desk' | 'state'> & { asked: NonNullable<ReturnType<typeof question>> }) {
  const id = useId();
  const { doing, said } = state;
  const { answer } = desk.acts;

  return (
    <section
      className="panel start-forge"
      role="region"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-words`}
    >
      <header>
        <h2 id={`${id}-title`}>{asked.title}</h2>
      </header>
      <div className="body">
        <div id={`${id}-words`} className="words">
          {asked.lines.map(({ text, problem }) => (
            <p key={text} className={problem ? 'note problem' : undefined}>
              {text}
            </p>
          ))}
          <p className="hint">{asked.later}</p>
        </div>
        <Said line={said.answer ? { text: said.answer, problem: true } : null} />
        <div className="row">
          <button
            type="button"
            className="button primary"
            disabled={doing.answer}
            onClick={() => answer(true)}
          >
            {`Start ${asked.who} now`}
          </button>
          <a className="button" href={to(desk.project.name, { on: 'tasks', tab: 'open' })}>
            Review tasks first
          </a>
          <button
            type="button"
            className="button"
            disabled={doing.answer}
            onClick={() => answer(false)}
          >
            {`Leave ${asked.who} off`}
          </button>
        </div>
      </div>
    </section>
  );
}
