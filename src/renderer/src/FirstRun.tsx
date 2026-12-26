import type { First } from '../../shared/helm';
import type { Screen } from './desk';
import { Badge, By, Panel, Rows, Said } from './Parts';
import { to } from './route';
import { leftOut, meanwhile, steps } from './starting';

/** The first run of a new project: each step with what it came to, or that it is at work or next. */
export function FirstRun({ first, desk, state }: Screen & { first: First }) {
  const { project } = desk;
  const all = steps(first, state.facts, project);
  const without = leftOut(state.facts);

  return (
    <Panel title="First run">
      <Said line={[meanwhile(first, project), ...(without ? [without] : [])]} />
      <Rows
        cols="80px minmax(0, 1fr) auto"
        first={all.length}
        items={all.map(({ who, text, state: is, place }) => ({
          key: who,
          href: place ? to(project.name, place) : undefined,
          cells: [
            who === 'reading' ? 'Reading' : <By key="who" who={who} />,
            <span key="text" className="about">
              {text}
            </span>,
            is === 'Working' || is === 'Failed' ? (
              <Badge key="state" tone={is === 'Working' ? 'violet' : 'amber'}>
                {is}
              </Badge>
            ) : (
              <span key="state" className="about">
                {is}
              </span>
            ),
          ],
        }))}
      />
    </Panel>
  );
}
