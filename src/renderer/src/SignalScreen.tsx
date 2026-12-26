import { AgentScreen } from './AgentScreen';
import { dayOf } from './counting';
import { working, type Screen } from './desk';
import { Every } from './Lead';
import { More, Panel, Said } from './Parts';
import { aloud, aside, barred, halt, numbers, offer, type Now } from './signaling';

/** The agent that finds people who are worth one email: its runs and its switch. */
export function SignalScreen({ desk, state, ai }: Screen) {
  const { signal, helm, release } = state.facts;
  const works = working(state);
  const fault = state.said.signal ?? null;
  const now: Now | null = signal && {
    signal,
    ai,
    atWork: works.signal,
    radar: works.radar,
    beacon: works.beacon,
    own: works.own?.name ?? null,
    reading: works.reading,
    fault,
  };
  const more = now ? aside(now) : [];
  // Helm can also say that a look found nothing to do. That belongs to its own screen.
  const unturned = state.said.helm?.problem ? state.said.helm : null;

  return (
    <AgentScreen
      desk={desk}
      state={state}
      who="signal"
      name="Signal"
      sub="Finds people who are worth one email about the product and writes a draft for each."
      numbers={signal ? numbers(signal, dayOf(new Date())) : []}
      said={now ? aloud(now) : fault ? { text: fault, problem: true } : null}
      action={
        <button
          type="button"
          className="button primary"
          disabled={!now || now.atWork || halt(now) !== null}
          onClick={desk.acts.signal}
        >
          {offer(works.signal)}
        </button>
      }
      switches={
        helm && (
          <>
            <Every
              which="signal"
              helm={helm}
              // Without a repo Helm gives Forge nothing.
              release={desk.project.repo ? release : null}
              doing={state.doing.helm ?? null}
              works={{ atWork: works.signal, stop: barred(ai) }}
              run={desk.acts.turn}
            />
            <Said line={unturned} />
          </>
        )
      }
    >
      {more.length > 0 && (
        <Panel label="A run of Signal">
          <div className="body">
            <More title="The last run, and what the next one does">
              {more.map(({ text }) => (
                <p key={text} className="note">
                  {text}
                </p>
              ))}
            </More>
          </div>
        </Panel>
      )}
    </AgentScreen>
  );
}
