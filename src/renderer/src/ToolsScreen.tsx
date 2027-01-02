import { useEffect, useState } from 'react';
import type { AiState, EngineName } from '../../shared/ai';
import type { Finding } from '../../shared/doctor';
import type { UsageBucket, UsageSummary } from '../../shared/usage';
import { agyCard, claudeCard, codexCard, LEAD, outlook, turns, type Card } from './cards';
import { Command } from './Command';
import { Icon } from './Icon';
import { Badge, Head, More, Panel, Rows, Said, Stats, Steps, PROJECT_STEPS } from './Parts';
import { hashOf } from './route';
import { useTyped, websiteSetup, repositorySetup, type RepositorySetup } from './typed';
import './settings.css';

const compactTokens = (n: number): string => {
  // The first number that rounds to a full million at one place. As thousands it is 1000.0k.
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
};

const cachePct = ({ input, cached }: UsageBucket): string => {
  const total = input + cached;
  if (total === 0) return '0% cached';
  return `${Math.round((cached / total) * 100)}% cached`;
};

const engineSplit = ({ byEngine }: UsageBucket): string => {
  const parts: string[] = [];
  if (byEngine.claude > 0) parts.push(`${byEngine.claude} Claude`);
  if (byEngine.agy > 0) parts.push(`${byEngine.agy} agy`);
  if (byEngine.codex > 0) parts.push(byEngine.codex + ' Codex');
  return parts.length > 0 ? parts.join(' · ') : 'No runs yet';
};

export function PlanUsage({ usage }: { usage: UsageSummary }) {
  const projects = Object.entries(usage.byProject).sort((a, b) => b[1].runs - a[1].runs);
  return (
    <Panel title="AI plan usage">
      <Stats
        items={[
          {
            name: 'Runs today',
            value: usage.today.runs,
            words: engineSplit(usage.today),
          },
          {
            name: 'Runs (7 days)',
            value: usage.week.runs,
            words: engineSplit(usage.week),
          },
          {
            name: 'Tokens (7 days)',
            value: `${compactTokens(usage.week.input)} in · ${compactTokens(usage.week.output)} out`,
            words: `${compactTokens(usage.week.cached)} cached (${cachePct(usage.week)})`,
          },
        ]}
      />
      {projects.length > 0 && (
        <Rows
          head={['Project (7d)', 'Runs', 'Tokens']}
          cols="minmax(0, 1fr) 80px 190px"
          items={projects.map(([project, bucket]) => ({
            key: project,
            cells: [
              project,
              String(bucket.runs),
              `${compactTokens(bucket.input)} in · ${compactTokens(bucket.output)} out`,
            ],
          }))}
        />
      )}
    </Panel>
  );
}

export type ToolRequest = 'check' | 'test' | 'enableCodex' | 'disableCodex';

/** What App.tsx knows of the AI tools, and how to ask again. */
export interface Tools {
  /** Null when the app could not say it. `said` then says why. */
  ai: AiState | null;
  /** What is on its way: a check, the test of agy or a change to Codex. */
  asking: ToolRequest | null;
  /** Why the last look or test did not work, when it did not. */
  said: string | null;
  /** Checks the tools, changes Codex or tests agy. Only that test uses the plan of the user. */
  ask: (what: ToolRequest) => void;
  hasProjects?: boolean;
  usage?: UsageSummary | null;
}

/** Whether a tool can be given jobs. */
function Readiness({ card }: { card: Card }) {
  return card.ready ? 'Ready' : <Badge tone="grey">Not ready</Badge>;
}

const cards = (ai: AiState) => [
  claudeCard(ai.claude),
  agyCard(ai.agy),
  ...(ai.codex ? [codexCard(ai.codex)] : []),
];

/** Each tool with its readiness alone, for the screens of the settings. */
export function ToolList({ ai }: { ai: AiState }) {
  return (
    <dl className="pairs ends">
      {cards(ai).map((card) => (
        <div key={card.name}>
          <dt>{card.name}</dt>
          <dd>
            <Readiness card={card} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One tool: how it stands, and what is left to do for it. */
function Tool({
  card,
  asking,
  ask,
  codex,
  first,
}: Pick<Tools, 'asking' | 'ask'> & { card: Card; codex?: AiState['codex']; first?: boolean }) {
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
          {first && card.command && (
            <p className="hint">
              Copy the command. Press Command + Space, type Terminal and press Return. Paste the
              command there, press Return again and follow the prompts.
            </p>
          )}
          {codex && (codex.enabled || (codex.current && codex.node && codex.signedIn)) && (
            <div className="row">
              <button
                type="button"
                className={first && !codex.enabled ? 'button primary' : 'button'}
                disabled={asking !== null}
                onClick={() => ask(codex.enabled ? 'disableCodex' : 'enableCodex')}
              >
                {codex.enabled ? 'Turn off Codex' : 'Use Codex'}
              </button>
            </div>
          )}
          {card.test && (
            <div className="row">
              <button
                type="button"
                className={first ? 'button primary' : 'button'}
                disabled={asking !== null}
                onClick={() => ask('test')}
              >
                {asking === 'test' ? 'Testing. This can take a few minutes…' : 'Run the test'}
              </button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

/** A plan choice only shows instructions. Enabling Codex or testing agy still takes a separate press. */
function Connect({
  ai,
  asking,
  ask,
  website,
}: Pick<Tools, 'asking' | 'ask'> & { ai: AiState; website: boolean }) {
  const [chosen, choose] = useState<EngineName | undefined>(website ? 'claude' : undefined);
  const { claude, agy, codex } = ai;
  const plans = [
    { id: 'claude', name: 'Claude', tool: claude, card: claudeCard(claude) },
    ...(codex
      ? [{ id: 'codex' as const, name: 'ChatGPT', tool: codex, card: codexCard(codex) }]
      : []),
    { id: 'agy', name: 'Google AI', tool: agy, card: agyCard(agy) },
  ] as const;
  const selected =
    plans.find(({ id }) => id === chosen) ??
    plans.find(({ tool }) => tool.ready) ??
    plans.find(
      ({ id, card }) =>
        card.test || (id === 'codex' && codex?.current && codex.node && codex.signedIn),
    ) ??
    plans.find(({ tool }) => tool.version) ??
    plans[0];
  return (
    <div className="connect-tool">
      <fieldset disabled={asking !== null}>
        <legend>Choose your AI plan</legend>
        {plans.map(({ id, name, tool, card }) => (
          <label key={id}>
            <input
              type="radio"
              name="setup-tool"
              value={id}
              checked={id === selected.id}
              onChange={() => choose(id)}
            />
            <span>
              {name}
              <small>{card.name}</small>
            </span>
            <small>{tool.ready ? 'Ready' : tool.version ? 'Installed' : 'Get started'}</small>
          </label>
        ))}
        <p className="hint">One plan is enough. Choose Claude for website scans.</p>
      </fieldset>
      <div className="tools" aria-live="polite">
        <Tool
          key={selected.id}
          card={selected.card}
          asking={asking}
          ask={ask}
          codex={selected.id === 'codex' ? codex : undefined}
          first={!ai.models || (website && selected.id === 'claude')}
        />
      </div>
    </div>
  );
}

/** Which model does which work. With one tool there is none that could take over. */
function Work({ models }: { models: NonNullable<AiState['models']> }) {
  const all = turns(models);
  const two = all.some(({ then }) => then);
  const name = (model: string) => <span className="mono">{model}</span>;
  const rows = (
    <>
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
      {models.quick && (
        <div className="body">
          <p className="note">
            Chat uses the same models as finding work. High-priority content, code and corrections
            use the models for writing changes. Only Claude Code handles web jobs.
          </p>
          <p className="note">
            At 70% of a reported weekly limit, other ready plans get priority. At 85%, autopilot
            leaves that plan for you. Reviews try a different tool from the writer first. This table
            shows the default order. For routine first drafts, recent results on the project can
            move another eligible model ahead. See Helm → Agent performance.
          </p>
        </div>
      )}
    </>
  );
  return (
    <More title="Show model routing">
      <Panel title="Which tool does which work">{rows}</Panel>
    </More>
  );
}

/** What else is left to set up on this Mac, one thing in a row. */
export function Missing({ found }: { found: readonly Finding[] }) {
  if (!found.length) return null;
  return (
    <Panel title="Left to set up on this Mac">
      {found.map(({ text, commands }) => (
        <div key={text} className="body">
          <p>{text}</p>
          {commands.map((command) => (
            <Command key={command} text={command} />
          ))}
        </div>
      ))}
    </Panel>
  );
}

/**
 * Asks what is missing when the screen opens, after each look at the tools, and when the user
 * comes back from setting something up. While all is in place nothing is asked again.
 */
function Setup({ asking }: { asking: Tools['asking'] }) {
  const [found, setFound] = useState<readonly Finding[]>([]);
  const [back, setBack] = useState(0);
  useEffect(() => {
    if (asking) return;
    let gone = false;
    void window.gritship.ai.missing().then(
      (now) => {
        if (!gone) setFound(now);
      },
      // The tools are what this screen is for. It is whole without this.
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [asking, back]);
  const left = found.length > 0;
  useEffect(() => {
    if (!left) return;
    const onFocus = () => setBack((times) => times + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [left]);
  return <Missing found={found} />;
}

/** The AI tools on this Mac, and which of them does what. */
export function ToolsScreen({ ai, asking, said, ask, hasProjects = true, usage = null }: Tools) {
  const [website] = useTyped(websiteSetup, '');
  const [repository] = useTyped<RepositorySetup | null>(repositorySetup, null);
  const next = ai ? outlook(ai) : null;
  const ready = next?.canContinue === true;
  const waiting = !!website && !ai?.claude.ready;
  const start = !hasProjects && ready && !waiting;
  const instructions = ai && <Connect ai={ai} asking={asking} ask={ask} website={!!website} />;
  let go = hasProjects ? 'Open projects' : 'Continue to add a project';
  let title = hasProjects ? 'AI tools' : 'Connect an AI tool';
  let note = next?.note;
  if (website) {
    go = 'Return to project setup';
    title = waiting ? 'Connect Claude Code' : 'Claude Code is ready';
    note = waiting
      ? 'Your website address is saved in this window. Sign in to Claude Code, then choose Check again.'
      : 'Return to your project to start the website scan.';
  } else if (start && ai) {
    const connected = cards(ai).filter((card) => card.ready);
    title = connected.length === 1 ? connected[0]!.name + ' is ready' : 'Your AI tools are ready';
    note = ai.claude.ready
      ? 'Paste a GitHub link or a website address on the next screen.'
      : 'Paste a GitHub project link on the next screen. Website scans need Claude Code.';
  }

  if (repository) {
    go = 'Review project';
    note = ready
      ? 'Your project and goal are saved in this window. Review them before starting the scan.'
      : 'Choose one tool to check your project. Your project and goal are saved in this window.';
  }
  return (
    <>
      {!hasProjects &&
        (website || repository ? (
          <Steps current={2} labels={PROJECT_STEPS} />
        ) : (
          <Steps current={start ? 2 : 1} />
        ))}
      <Head title={title} sub={LEAD}>
        <button
          type="button"
          className={!waiting && (ready || (!hasProjects && ai)) ? 'button' : 'button primary'}
          disabled={asking !== null}
          onClick={() => ask('check')}
        >
          {asking === 'check' ? 'Checking…' : 'Check again'}
        </button>
        {!ready && (repository || website) && (
          <a className="button" href={hashOf({ at: 'projects' })}>
            Edit project
          </a>
        )}
        {ready && (
          <a className={waiting ? 'button' : 'button primary'} href={hashOf({ at: 'projects' })}>
            {go}
          </a>
        )}
      </Head>
      <Said line={said ? { text: said, problem: true } : null} />
      {ai && (
        <>
          <p className="tool-status" role="status">
            {note}
            {!ready && ' GritShip checks again automatically when you switch back to this window.'}
          </p>
          <Setup asking={asking} />
          {/* What a check or the test found is read out: it can come minutes after the press. */}
          {hasProjects ? (
            <div className="tools" aria-live="polite">
              <Tool card={claudeCard(ai.claude)} asking={asking} ask={ask} first={waiting} />
              <Tool card={agyCard(ai.agy)} asking={asking} ask={ask} />
              {ai.codex && (
                <Tool card={codexCard(ai.codex)} asking={asking} ask={ask} codex={ai.codex} />
              )}
            </div>
          ) : start ? (
            <More title="Manage AI tools">
              <p className="note">{next?.note}</p>
              {instructions}
            </More>
          ) : (
            instructions
          )}
          {usage && usage.week.runs > 0 && <PlanUsage usage={usage} />}
          {ai.models && <Work models={ai.models} />}
        </>
      )}
    </>
  );
}
