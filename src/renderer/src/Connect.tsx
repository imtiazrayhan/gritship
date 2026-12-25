import { useCallback, useEffect, useState } from 'react';
import type { AiState } from '../../shared/ai';
import { agyCard, claudeCard, outlook, who, type Card } from './cards';

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    // When copying fails, the command can still be selected by hand.
    void navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <div className="command">
      <code>{text}</code>
      <button type="button" className="button" onClick={copy}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function Tool({ card, testing, onTest }: { card: Card; testing: boolean; onTest: () => void }) {
  return (
    <section className="card" aria-label={card.name}>
      <header>
        <h2>{card.name}</h2>
        <span className={card.ready ? 'pill yes' : 'pill no'}>
          {card.ready ? 'Ready' : 'Not ready'}
        </span>
      </header>
      <p className="about">{card.about}</p>
      <dl className="rows">
        {card.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className={row.ok ? 'yes' : 'no'}>{row.value}</dd>
          </div>
        ))}
      </dl>
      {card.todo && <p className="todo">{card.todo}</p>}
      {card.command && <Command text={card.command} />}
      {card.test && (
        <button type="button" className="button" disabled={testing} onClick={onTest}>
          {testing ? 'Testing. This can take a few minutes…' : 'Run the test'}
        </button>
      )}
    </section>
  );
}

export function Connect({ onContinue }: { onContinue: () => void }) {
  const [state, setState] = useState<AiState | null>(null);
  const [busy, setBusy] = useState<'check' | 'test' | null>('check');
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(async (what: 'check' | 'test') => {
    setBusy(what);
    setError(null);
    try {
      const { ai } = window.gritship;
      setState(await (what === 'test' ? ai.testAgy() : ai.state()));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void ask('check');
  }, [ask]);

  const next = state ? outlook(state) : null;

  return (
    <main className="connect">
      <h1>Connect an AI</h1>
      <p className="lead">
        The agents of GritShip work with an AI tool that is installed on this Mac, on your own plan.
        GritShip starts the tool. It never sees your sign-in.
      </p>

      <div aria-live="polite">
        {!state && !error && <p className="note">Looking for the AI tools on this Mac…</p>}
        {error && <p className="note problem">The tools could not be checked: {error}</p>}
        {state && (
          <>
            <div className="cards">
              <Tool card={claudeCard(state.claude)} testing={false} onTest={() => {}} />
              <Tool
                card={agyCard(state.agy)}
                testing={busy === 'test'}
                onTest={() => void ask('test')}
              />
            </div>
            {state.models && (
              <section className="plan" aria-label="Who does what">
                <h2>Who does what</h2>
                <dl className="rows">
                  {who(state.models).map((line) => (
                    <div key={line.work}>
                      <dt>{line.work}</dt>
                      <dd className="models">{line.models}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            <p className="note">{next?.note}</p>
          </>
        )}
      </div>

      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={busy !== null}
          onClick={() => void ask('check')}
        >
          {busy === 'check' && state ? 'Checking…' : 'Check again'}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!next?.canContinue || busy !== null}
          onClick={onContinue}
        >
          Continue
        </button>
      </div>
    </main>
  );
}
