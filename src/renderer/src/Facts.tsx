import type { Project } from '../../shared/project';
import { facts } from './adding';

/** An address or a folder may break after a slash, and so not in the middle of a name. */
const breakable = (text: string) =>
  text.split('/').flatMap((part, at) => (at === 0 ? [part] : ['/', <wbr key={at} />, part]));

/** What the link of a project says about it: where its code or its site is, and its folder. */
export function Facts({ project }: { project: Project }) {
  return (
    <dl className="rows">
      {facts(project).map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{breakable(fact.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
