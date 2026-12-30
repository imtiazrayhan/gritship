import type { First } from '../../shared/helm';
import type { Screen } from './desk';
import { Badge, By, Panel, Rows, Said, type Tone } from './Parts';
import { to } from './route';
import { leftOut, meanwhile, steps, type Step } from './starting';

/** The states that need a look have a badge. Any other is said in plain words. */
const TONES: Partial<Record<Step['state'], Tone>> = {
  Working: 'violet',
  Failed: 'amber',
  'Waits for you': 'blue',
};

/** The first run of a new project: each step with what it came to, or that it is at work or next. */
export function FirstRun({ first, desk, state }: Screen & { first: First }) {
  const { project } = desk;
  const all = steps(first, state.facts, project);
  const without = leftOut(state.facts);

  return (
    <Panel title="First run">
      {project.repo && (
        <p className="body note">
          Your repository and AI tool are enough to get started. Forge and Beacon can work on code
          and content in parallel.{' '}
          {state.facts.release?.on
            ? state.facts.helm?.sentinel?.requirePull
              ? 'Changes go through pull requests. Sentinel can merge eligible PRs only in Autonomous mode.'
              : 'Auto-deploy is on. Changes that pass all release checks can go straight to the main branch.'
            : 'They can push branches and open pull requests on GitHub.'}
        </p>
      )}
      <Said line={[meanwhile(first), ...(without ? [without] : [])]} />
      <Rows
        cols="80px minmax(0, 1fr) auto"
        first={all.length}
        items={all.map(({ who, text, state: is, place }) => ({
          key: who,
          href: place ? to(project.name, place) : undefined,
          cells: [
            who === 'reading' ? 'Reading' : <By who={who} />,
            <span className="about">{text}</span>,
            TONES[is] ? <Badge tone={TONES[is]}>{is}</Badge> : <span className="about">{is}</span>,
          ],
        }))}
      />
    </Panel>
  );
}
