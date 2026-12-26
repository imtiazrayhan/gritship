import type { AiState } from '../../shared/ai';
import { agyCard, claudeCard, LEAD, outlook, turns, type Card } from './cards';
import { Command } from './Command';
import { Icon } from './Icon';
import { Badge, Head, Panel, Rows, Said } from './Parts';
import './settings.css';

/** What App.tsx knows of the AI tools, and how to ask again. */
export interface Tools {
  /** Null when the app could not say it. `said` then says why. */
  ai: AiState | null;
  /** What is on its way: a look at the tools, or the test of agy. */
  asking: 'check' | 'test' | null;
  /** Why the last look or test did not work, when it did not. */
  said: string | null;
  /** Looks again, or has agy tested. Only that test uses the plan of the user. */
  ask: (what: 'check' | 'test') => void;
}

/** Whether a tool can be given jobs. */
export function Readiness({ card }: { card: Card }) {
  return card.ready ? 'Ready' : <Badge tone="grey">Not ready</Badge>;
}

/** One tool: how it stands, and what is left to do for it. */
function Tool({ card, asking, test }: { card: Card; asking: Tools['asking']; test: () => void }) {
  return (
    <Panel title={card.name} right={<Readiness card={card} />}>
      <p className="hint under">{card.about}</p>
      <dl className="pairs">
        {card.rows.map(({ label, value, ok }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={ok ? undefined : 'bad'}>
              {!ok && <Icon name="warn" size={14} />}
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {card.todo && (
        <div className="body todo">
          <p>{card.todo}</p>
          {card.command && <Command text={card.command} />}
          {card.test && (
            <div className="row">
              <button type="button" className="button" disabled={asking !== null} onClick={test}>
                {asking === 'test' ? 'Testing. This can take a few minutes…' : 'Run the test'}
              </button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

/** Which model does which work. With one tool there is none that could take over. */
function Work({ models }: { models: NonNullable<AiState['models']> }) {
  const all = turns(models);
  const two = all.some(({ then }) => then);
  const name = (model: string) => <span className="mono">{model}</span>;
  return (
    <Panel title="Which tool does which work">
      <Rows
        cols={two ? '180px minmax(0, 1fr) minmax(0, 1fr)' : '180px minmax(0, 1fr)'}
        narrow={{
          cols: two ? '120px minmax(0, 1fr) minmax(0, 1fr)' : '120px minmax(0, 1fr)',
          hide: [],
        }}
        head={two ? ['Work', 'First', 'When the first cannot'] : ['Work', 'Model']}
        items={all.map(({ work, first, then }) => ({
          key: work,
          cells: [work, name(first), ...(two ? [then && name(then)] : [])],
        }))}
      />
    </Panel>
  );
}

/** The AI tools on this Mac, and which of them does what. */
export function ToolsScreen({ ai, asking, said, ask }: Tools) {
  return (
    <>
      <Head title="AI tools" sub={LEAD}>
        <button
          type="button"
          className="button primary"
          disabled={asking !== null}
          onClick={() => ask('check')}
        >
          {asking === 'check' ? 'Checking…' : 'Check again'}
        </button>
      </Head>
      <Said line={said ? { text: said, problem: true } : null} />
      {ai && (
        <>
          {/* What a check or the test found is read out: it can come minutes after the press. */}
          <div className="tools" aria-live="polite">
            <Tool card={claudeCard(ai.claude)} asking={asking} test={() => ask('test')} />
            <Tool card={agyCard(ai.agy)} asking={asking} test={() => ask('test')} />
          </div>
          {ai.models && <Work models={ai.models} />}
          <Said line={{ text: outlook(ai).note, problem: false }} />
        </>
      )}
    </>
  );
}
