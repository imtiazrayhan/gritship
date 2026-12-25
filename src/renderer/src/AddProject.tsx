import { useEffect, useState, type FormEvent } from 'react';
import type { AiState } from '../../shared/ai';
import type { Project } from '../../shared/project';
import { facts, next, problem, type Problem } from './adding';
import { Command } from './Command';

/** An address or a folder may break after a slash, and so not in the middle of a name. */
const breakable = (text: string) =>
  text.split('/').flatMap((part, at) => (at === 0 ? [part] : ['/', <wbr key={at} />, part]));

const told = (error: unknown) =>
  problem('failed', error instanceof Error ? error.message : String(error));

export function AddProject({ ai, onBack }: { ai: AiState; onBack: () => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Problem | null>(null);

  useEffect(() => {
    // The screen may be left before the answer is there.
    let shown = true;
    window.gritship.projects.list().then(
      (found) => shown && setProjects(found),
      (error: unknown) => shown && setTrouble(told(error)),
    );
    return () => {
      shown = false;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setTrouble(null);
    try {
      const added = await window.gritship.projects.add(link);
      if (added.ok) {
        setProjects(await window.gritship.projects.list());
        setLink('');
      } else {
        setTrouble(problem(added.why, added.detail));
      }
    } catch (error) {
      setTrouble(told(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen">
      <h1>Add a project</h1>
      <p className="lead">
        Give GritShip the GitHub repo of your product, or its website when it has no repo. A repo is
        cloned into a folder of GritShip's own, with the git sign-in that your Mac already has. Your
        own working folder is not touched.
      </p>

      <form className="add" onSubmit={(event) => void submit(event)}>
        <label htmlFor="link">Link to the repo or the website</label>
        <div className="field">
          <input
            id="link"
            type="text"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="github.com/you/your-repo"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoFocus
            disabled={busy}
          />
          <button type="submit" className="button primary" disabled={busy || !link.trim()}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>

      <div className="told" aria-live="polite">
        {busy && <p className="note">Checking the link. To clone a repo can take a few minutes.</p>}
        {trouble && <p className="note problem">{trouble.text}</p>}
        {trouble?.command && <Command text={trouble.command} />}
      </div>

      {projects.length > 0 && (
        <section className="plan" aria-label="Your projects">
          <h2>Your projects</h2>
          <div className="cards">
            {projects.map((project) => (
              <section className="card" key={project.name} aria-label={project.name}>
                <h3>{project.name}</h3>
                <dl className="rows">
                  {facts(project).map((fact) => (
                    <div key={fact.label}>
                      <dt>{fact.label}</dt>
                      <dd>{breakable(fact.value)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          {next(projects, ai).map((note) => (
            <p className="note" key={note}>
              {note}
            </p>
          ))}
        </section>
      )}

      <div className="actions">
        <button type="button" className="button" onClick={onBack}>
          Back to the AI tools
        </button>
      </div>
    </main>
  );
}
