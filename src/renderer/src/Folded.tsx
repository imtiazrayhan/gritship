import type { Line } from './beaconing';
import { More, Panel } from './Parts';

/**
 * What is known of the last run of an agent and what the next one does, folded away under its runs.
 * What the user has to know now is said at the top of the screen instead.
 */
export function Folded({ lines }: { lines: readonly Line[] }) {
  if (!lines.length) return null;
  return (
    <Panel label="About the runs">
      <div className="body">
        <More title="About the last run and the next one">
          {lines.map(({ text }) => (
            <p className="note" key={text}>
              {text}
            </p>
          ))}
        </More>
      </div>
    </Panel>
  );
}
