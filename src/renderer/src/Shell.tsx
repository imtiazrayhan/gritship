import { useState, type ReactNode } from 'react';
import type { Screen } from './desk';
import { Icon } from './Icon';
import { hashOf, to, type Place } from './route';

const views = [
  ['overview', 'orbit', 'Harbor'],
  ['studio', 'studio', 'Studio'],
  ['screens', 'list', 'Screens'],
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
  const [target, setTarget] = useState<boolean | null>(null);
  if (target !== null && helm?.on === target) setTarget(null);
  const problem =
    target !== null && project?.state.said.helm?.problem && project.state.said.helm.text;
  return (
    <div className="shell">
      <div className="window-bar">
        {project && (
          <nav aria-label="Workspace">
            {views.map(([on, icon, label]) => (
              <a
                key={on}
                href={to(project.desk.project.name, { on })}
                aria-current={project.place.on === on ? 'page' : undefined}
              >
                <Icon name={icon} />
                {label}
              </a>
            ))}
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
              <kbd>⌘ K</kbd>
            </button>
          )}
          {project && helm && !helm.one && project.state.facts.profile?.found && (
            <label>
              Autopilot
              <button
                type="button"
                className="switch"
                role="switch"
                aria-checked={helm.on}
                disabled={project.state.doing.helm !== undefined}
                onClick={() => {
                  setTarget(!helm.on);
                  project.desk.acts.turn('turn', !helm.on);
                }}
              />
            </label>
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
