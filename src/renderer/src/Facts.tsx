import type { Project } from '../../shared/project';
import { facts } from './adding';

/** An address or a folder may break after a slash, and so not in the middle of a name. */
const breakable = (text: string) =>
  text.split('/').flatMap((part, at) => (at === 0 ? [part] : ['/', <wbr key={at} />, part]));

/** What is known of a project: where its code or its site is, its folder, and when it was added. */
export function Facts({ project }: { project: Project }) {
  return (
    <dl className="pairs">
      {facts(project).map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={label === 'Folder' ? 'mono' : undefined}>{breakable(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
