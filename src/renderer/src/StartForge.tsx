import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { Screen } from './desk';
import { Said } from './Parts';
import { question } from './starting';

/**
 * Asks once whether Forge starts the work of a new project, over whichever screen of it is open. It
 * is there until the app has the answer.
 */
export function StartForge({ desk, state }: Pick<Screen, 'desk' | 'state'>) {
  const asked = question(state.facts);
  return asked && <Dialog desk={desk} state={state} asked={asked} />;
}

function Dialog({
  desk,
  state,
  asked,
}: Pick<Screen, 'desk' | 'state'> & { asked: NonNullable<ReturnType<typeof question>> }) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const { doing, said } = state;
  const { answer } = desk.acts;

  // After each draw: the browser closes it at a second Escape. An answer that did not reach the app
  // leaves the question open, and then it has to be there again.
  useEffect(() => {
    const { current } = box;
    if (!current || current.open || doing.answer) return;
    current.showModal();
    // It comes by itself, perhaps while the user types. On a button, the next key would answer.
    title.current?.focus();
  });
  // Gives the focus back to where it was. The browser does that only while it is on the page.
  useLayoutEffect(() => {
    const { current } = box;
    return () => current?.close();
  }, []);

  return (
    <dialog
      ref={box}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-words`}
      onCancel={(event) => {
        event.preventDefault();
        answer(false);
      }}
      onClose={({ currentTarget: { open, isConnected } }) => {
        // Only the second Escape gets here with a dialog that is closed and still on the page. One
        // that goes away with its project was not answered.
        if (!open && isConnected) answer(false);
      }}
    >
      <h2 id={`${id}-title`} ref={title} tabIndex={-1}>
        {asked.title}
      </h2>
      <div id={`${id}-words`}>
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
          Start Forge now
        </button>
        <button
          type="button"
          className="button"
          disabled={doing.answer}
          onClick={() => answer(false)}
        >
          Leave Forge off
        </button>
      </div>
    </dialog>
  );
}
