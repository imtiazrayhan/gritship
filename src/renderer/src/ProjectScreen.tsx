import { useEffect, useState, type FormEvent } from 'react';
import type { AiState } from '../../shared/ai';
import type { Profile, Read } from '../../shared/profile';
import type { Project } from '../../shared/project';
import { Facts } from './Facts';
import { Tasks } from './Tasks';
import { blocked, byline, promise, trouble } from './reading';

const failed = (error: unknown) =>
  trouble('failed', error instanceof Error ? error.message : String(error));

export function ProjectScreen({
  project,
  ai,
  onBack,
}: {
  project: Project;
  ai: AiState;
  onBack: () => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [about, setAbout] = useState('');
  const [audience, setAudience] = useState('');
  // look: the app is asked what it knows. read: an AI reads. save: the user's words are saved.
  const [busy, setBusy] = useState<'look' | 'read' | 'save' | null>('look');
  const [problem, setProblem] = useState<string | null>(null);

  const take = (found: Profile) => {
    setProfile(found);
    setAbout(found.about);
    setAudience(found.audience);
  };
  const show = (result: Read) => {
    if (result.ok) take(result.profile);
    else setProblem(trouble(result.why, result.detail));
  };

  useEffect(() => {
    // The screen may be left before an answer is there.
    let shown = true;
    const { projects } = window.gritship;
    void (async () => {
      try {
        const known = await projects.known(project.name);
        if (!shown) return;
        if (known.profile) take(known.profile);
        if (known.reading) {
          // A reading that was started before this screen opened goes on. To ask again is to
          // wait for the same reading.
          setBusy('read');
          const result = await projects.read(project.name);
          if (shown) show(result);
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
    // `take` and `show` only set state, so the name of the project is all that this depends on.
  }, [project.name]);

  const act = async (what: 'read' | 'save', ask: () => Promise<Read>) => {
    setBusy(what);
    setProblem(null);
    try {
      show(await ask());
    } catch (error) {
      setProblem(failed(error));
    } finally {
      setBusy(null);
    }
  };
  const read = () => void act('read', () => window.gritship.projects.read(project.name));
  const save = (event: FormEvent) => {
    event.preventDefault();
    void act('save', () => window.gritship.projects.correct(project.name, { about, audience }));
  };

  const stop = blocked(project, ai);
  const changed =
    profile !== null && (about.trim() !== profile.about || audience.trim() !== profile.audience);

  return (
    <main className="screen">
      <h1>{project.name}</h1>
      <div className="summary">
        <Facts project={project} />
      </div>

      {profile && (
        <>
          <form className="words" onSubmit={save}>
            <h2>What GritShip understood</h2>
            <p className="about">{byline(profile)} Correct the words that are wrong.</p>
            <label htmlFor="about">What the product is</label>
            <textarea
              id="about"
              rows={4}
              maxLength={400}
              value={about}
              onChange={(event) => setAbout(event.target.value)}
              disabled={busy !== null}
            />
            <label htmlFor="audience">Who it is for</label>
            <textarea
              id="audience"
              rows={2}
              maxLength={300}
              value={audience}
              onChange={(event) => setAudience(event.target.value)}
              disabled={busy !== null}
            />
            {profile.stack.length > 0 && (
              <p className="about">Built with: {profile.stack.join(', ')}.</p>
            )}
            <div>
              <button
                type="submit"
                className="button"
                disabled={!changed || !about.trim() || busy !== null}
              >
                {busy === 'save' ? 'Saving…' : 'Save my words'}
              </button>
            </div>
          </form>

          <section className="plan" aria-label="Suggested agents">
            <h2>Suggested agents</h2>
            <div className="cards">
              {profile.agents.map((agent) => (
                <section className="card" key={agent.id} aria-label={agent.name}>
                  <header>
                    <h3>{agent.name}</h3>
                    <span className={agent.fits ? 'pill yes' : 'pill off'}>
                      {agent.fits ? 'Suggested' : 'Not suggested'}
                    </span>
                  </header>
                  <p className="about">{agent.does}</p>
                  <p className="todo">{agent.why}</p>
                </section>
              ))}
            </div>
            <p className="note">
              Of these four, Radar works, and Forge changes code when you ask it to, on a task
              below. Helm, which leads them, is below too. Beacon and Signal are not built yet.
            </p>
          </section>

          {/* A reading replaces the words that Radar works from, so the two take turns. */}
          <Tasks project={project} ai={ai} paused={busy !== null} />
        </>
      )}

      <div className="told" aria-live="polite">
        {!profile && busy === null && (
          <p className="note">GritShip has not read this project yet.</p>
        )}
        {busy === 'read' && (
          <p className="note">
            Reading the project. This can take a few minutes. You can leave this screen, and the
            reading goes on.
          </p>
        )}
        {problem && <p className="note problem">{problem}</p>}
        {busy !== 'read' && busy !== 'look' && (
          <p className="note">{stop ?? promise(project, profile !== null)}</p>
        )}
      </div>

      <div className="actions">
        <button type="button" className="button" onClick={onBack}>
          Back to the projects
        </button>
        <button
          type="button"
          className={profile ? 'button' : 'button primary'}
          disabled={busy !== null || stop !== null}
          onClick={read}
        >
          {busy === 'read' ? 'Reading…' : profile ? 'Read again' : 'Read the project'}
        </button>
      </div>
    </main>
  );
}
