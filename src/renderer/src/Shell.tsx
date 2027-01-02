import { useState, type ReactNode } from 'react';
import { working, type Screen } from './desk';
import { Icon } from './Icon';
import { hashOf, to, type Place } from './route';

const views = [
  ['studio', 'studio', 'Review queue'],
  ['progress', 'activity', 'Progress'],
  ['screens', 'list', 'All screens'],
] as const;

export function Shell({
  side,
  children,
  project,
  openPalette,
}: {
  side: ReactNode;
  children: ReactNode;
  project?: Screen & { place: Place };
  openPalette?: () => void;
}) {
  const helm = project?.state.facts.helm;
  const name = project?.desk.project.name;
  const active = project && working(project.state);
  const running =
    active &&
    (active.helm ||
      active.radar ||
      active.beacon ||
      active.beaconWork !== null ||
      active.signal ||
      active.forge !== null ||
      active.own.length > 0 ||
      helm?.sentinel?.busy ||
      project?.state.doing.read === 'read');
  const [pausingAll, setPausingAll] = useState(false);
  const [target, setTarget] = useState<boolean | null>(null);
  if (target !== null && helm?.on === target) setTarget(null);
  const problem =
    target !== null && project?.state.said.helm?.problem && project.state.said.helm.text;
  return (
    <div className="shell">
      <div className="window-bar">
        {project && (
          <nav aria-label="Workspace">
            {views.map(([on, icon, label]) =>
              on !== 'screens' && project.state.facts.profile?.found === null ? null : (
                <a
                  key={on}
                  href={to(project.desk.project.name, { on })}
                  aria-current={project.place.on === on ? 'page' : undefined}
                >
                  <Icon name={icon} />
                  {label}
                </a>
              ),
            )}
          </nav>
        )}
        <div className="window-actions">
          {openPalette && (
            <button
              type="button"
              aria-label="Open command palette"
              title="Search commands and projects"
              onClick={openPalette}
            >
              <Icon name="search" />
              Search
              <kbd>⌘ K</kbd>
            </button>
          )}
          {project && helm && !helm.one && project.state.facts.profile?.found && (
            <>
              <label title={'Automatic starts in ' + name + '. Pausing lets current jobs finish.'}>
                {helm.on ? 'Autopilot' : 'Paused'}
                <button
                  type="button"
                  className="switch"
                  role="switch"
                  aria-checked={helm.on}
                  aria-label={'Autopilot in ' + name}
                  aria-description="Pausing stops new automatic assignments. Current jobs continue."
                  disabled={project.state.doing.helm !== undefined}
                  onClick={() => {
                    setTarget(!helm.on);
                    project.desk.acts.turn('turn', !helm.on);
                  }}
                />
              </label>
              <button
                type="button"
                className="job-toggle"
                popoverTarget="project-work"
                aria-label="Autopilot and running jobs"
                title="Autopilot and running jobs"
              >
                ▾
              </button>
              <div className="job-menu" popover="auto" id="project-work">
                <strong>{name}</strong>
                <p>
                  {helm.on
                    ? 'Automatic starts are on. Pause Autopilot to let current jobs finish without starting new ones.'
                    : 'Automatic starts are paused. Current jobs can finish.'}{' '}
                  Closing the window keeps GritShip running.
                </p>
                <button
                  type="button"
                  disabled={project.state.doing.helm !== undefined}
                  onClick={() => {
                    setTarget(!helm.on);
                    project.desk.acts.turn('turn', !helm.on);
                  }}
                >
                  {helm.on ? 'Pause' : 'Resume'} automatic starts in {name}
                </button>
                {running && project.desk.acts.stop && (
                  <button type="button" onClick={project.desk.acts.stop}>
                    Stop current jobs in {name}
                  </button>
                )}
                {project.desk.acts.pauseAll && (
                  <button
                    type="button"
                    disabled={project.state.doing.helm !== undefined}
                    onClick={() => {
                      setPausingAll(true);
                      project.desk.acts.pauseAll();
                    }}
                  >
                    Pause automatic starts in all projects
                  </button>
                )}
                {pausingAll && project.state.said.helm && (
                  <p role="status">{project.state.said.helm.text}</p>
                )}
              </div>
            </>
          )}
          {!project && openPalette && (
            <a href={hashOf({ at: 'preferences' })}>
              <Icon name="settings" /> Preferences
            </a>
          )}
          {problem && (
            <div role="alert" className="autopilot-error">
              {problem}
              <button type="button" onClick={() => setTarget(null)}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>
      {side}
      <main>
        <div>{children}</div>
      </main>
    </div>
  );
}
