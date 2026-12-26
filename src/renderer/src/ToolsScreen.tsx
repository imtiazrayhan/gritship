import type { AiState } from '../../shared/ai';
import { agyCard, claudeCard, LEAD, outlook, turns, type Card } from './cards';
import { Command } from './Command';
import { Icon } from './Icon';
import { Badge, Head, More, Panel, Rows, Said } from './Parts';
import { hashOf } from './route';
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
  /** False on first run before the user has added any project. */
  hasProjects?: boolean;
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
function Work({
  models,
  open = false,
}: {
  models: NonNullable<AiState['models']>;
  open?: boolean;
}) {
  const all = turns(models);
  const two = all.some(({ then }) => then);
  const name = (model: string) => <span className="mono">{model}</span>;
  const rows = (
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
  );
  return (
    <Panel title="Which tool does which work">
      {open ? (
        rows
      ) : (
        <div className="body">
          <More title="Show model routing">{rows}</More>
        </div>
      )}
    </Panel>
  );
}

/** The AI tools on this Mac, and which of them does what. */
export function ToolsScreen({ ai, asking, said, ask, hasProjects = true }: Tools) {
  const next = ai ? outlook(ai) : null;
  const ready = next?.canContinue === true;
  const go = hasProjects ? 'Open projects' : 'Continue to add a project';

  return (
    <>
      <Head title="AI tools" sub={LEAD}>
        <button
          type="button"
          className={ready ? 'button' : 'button primary'}
          disabled={asking !== null}
          onClick={() => ask('check')}
        >
          {asking === 'check' ? 'Checking…' : 'Check again'}
        </button>
        {ready && (
          <a className="button primary" href={hashOf({ at: 'projects' })}>
            {go}
          </a>
        )}
      </Head>
      {!hasProjects && (
        <ol className="stepper" aria-label="Setup steps">
          <li className={ready ? 'done' : 'now'}>1. Connect AI</li>
          <li className={ready ? 'now' : undefined}>2. Add project</li>
          <li>3. First audit</li>
        </ol>
      )}
      <Said line={said ? { text: said, problem: true } : null} />
      {ai && (
        <>
          {ready && (
            <Panel label="Ready to continue">
              <div className="body ready-bar">
                <p className="note">{next.note}</p>
                <a className="button primary" href={hashOf({ at: 'projects' })}>
                  {go}
                </a>
              </div>
            </Panel>
          )}
          {/* What a check or the test found is read out: it can come minutes after the press. */}
          <div className="tools" aria-live="polite">
            <Tool card={claudeCard(ai.claude)} asking={asking} test={() => ask('test')} />
            <Tool card={agyCard(ai.agy)} asking={asking} test={() => ask('test')} />
          </div>
          {ai.models && <Work models={ai.models} open={hasProjects} />}
          {!ready && (
            <Said
              line={[
                { text: next?.note ?? '', problem: false },
                {
                  text: 'GritShip checks again automatically when you switch back to this window after signing in.',
                  problem: false,
                },
              ]}
            />
          )}
        </>
      )}
    </>
  );
}
