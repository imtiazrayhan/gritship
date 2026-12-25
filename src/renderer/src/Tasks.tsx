import { useEffect, useState } from 'react';
import type { AiState } from '../../shared/ai';
import type { Board } from '../../shared/board';
import type { Project } from '../../shared/project';
import { doer, fresh, held, ordered, outcome, paragraphs, pledge, rank } from './planning';
import { trouble } from './reading';

const failed = (error: unknown) =>
  trouble('failed', error instanceof Error ? error.message : String(error));

/** The parts of a task, in the order shown. */
const PARTS = [
  ['why', 'Why it matters'],
  ['evidence', 'What was seen'],
  ['todo', 'What to do'],
  ['done', 'Done when'],
] as const;

/** The tasks of a project, and the button that has its Board agent run. */
export function Tasks({
  project,
  ai,
  paused,
}: {
  project: Project;
  ai: AiState;
  /** True while the screen does something that a run must wait for. */
  paused: boolean;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  // look: the app is asked what the board holds. run: the Board agent runs.
  const [busy, setBusy] = useState<'look' | 'run' | null>('look');
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    // The screen may be left before an answer is there.
    let shown = true;
    const boards = window.gritship.board;
    void (async () => {
      try {
        const known = await boards.known(project.name);
        if (!shown) return;
        setBoard(known);
        if (known.running) {
          // A run that was started before this screen opened goes on. To ask again is to wait
          // for the same run.
          setBusy('run');
          const after = await boards.run(project.name);
          if (shown) setBoard(after);
        }
      } catch (error) {
        if (shown) setProblem(failed(error));
      } finally {
        if (shown) setBusy(null);
      }
    })();
    return () => {
      shown = false;
    };
  }, [project.name]);

  const run = async () => {
    setBusy('run');
    setProblem(null);
    try {
      setBoard(await window.gritship.board.run(project.name));
    } catch (error) {
      setProblem(failed(error));
    } finally {
      setBusy(null);
    }
  };

  const stop = board ? held(project, ai, board) : null;

  return (
    <section className="plan" aria-label="Tasks">
      <h2>Tasks</h2>
      {board && board.tasks.length > 0 && (
        <div className="tasks">
          {ordered(board.tasks).map((task) => (
            <details className="task" key={task.id}>
              <summary>
                <span className="title">{task.title}</span>
                {fresh(task, board.last) && <span className="pill yes">New</span>}
                <span className={task.priority === 'p1' ? 'pill no' : 'pill off'}>
                  {rank(task.priority)}
                </span>
              </summary>
              <dl>
                {PARTS.map(([part, label]) => (
                  <div key={part}>
                    <dt>{label}</dt>
                    <dd>
                      {paragraphs(task[part]).map((text, n) => (
                        <p key={n}>{text}</p>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="about">{doer(task)}</p>
            </details>
          ))}
        </div>
      )}

      <div className="told" aria-live="polite">
        {board && !board.last && board.tasks.length === 0 && busy === null && (
          <p className="note">The Board agent has not run for this project yet.</p>
        )}
        {board?.last && busy !== 'run' && (
          <p className={board.last.ok ? 'note' : 'note problem'}>{outcome(board.last)}</p>
        )}
        {busy === 'run' && (
          <p className="note">
            The Board agent is at work. This can take a few minutes. You can leave this screen, and
            the run goes on.
          </p>
        )}
        {problem && <p className="note problem">{problem}</p>}
        {board && busy === null && <p className="note">{stop ?? pledge(project, board.room)}</p>}
      </div>

      <div className="actions">
        <button
          type="button"
          className="button primary"
          disabled={busy !== null || paused || !board || stop !== null}
          onClick={() => void run()}
        >
          {busy === 'run' ? 'The Board agent is at work…' : 'Run the Board agent now'}
        </button>
      </div>
    </section>
  );
}
