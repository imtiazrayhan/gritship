import { currentLocale } from './locale';
import { charted } from './surveying';

/** The height of the highest bar, and the most that one push adds to a bar. */
const HIGH = 80;
const STEP = 40;

/** How many changes were pushed on each day, as one bar for each day. */
export function Chart({ days }: { days: readonly { day: number; count: number }[] }) {
  const most = Math.max(...days.map(({ count }) => count));
  const step = Math.min(STEP, HIGH / most);
  const named = new Intl.DateTimeFormat(currentLocale(), { day: 'numeric', month: 'long' });

  return (
    <div className="chart">
      <div role="img" aria-label={charted(days)}>
        {days.map(({ day, count }) => (
          <span key={day} title={`${named.format(day)}: ${count} pushed`}>
            {/* A bar of the lowest height is one push, unless no other bar is there to compare. */}
            {count > 0 && (count > 1 || most === 1) && <b>{count}</b>}
            {count > 0 && <i style={{ height: Math.round(count * step) }} />}
          </span>
        ))}
      </div>
      <div aria-hidden="true">
        {days.map(({ day }) => (
          <span key={day}>{new Date(day).getDate()}</span>
        ))}
      </div>
    </div>
  );
}
