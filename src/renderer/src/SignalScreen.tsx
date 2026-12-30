import { AgentScreen } from './AgentScreen';
import { dayOf } from './counting';
import { working, type Screen } from './desk';
import { Every } from './Lead';
import { OutreachPanel } from './Outreach';
import { Said } from './Parts';
import { aloud, aside, barred, halt, numbers, offer, scheduled, type Now } from './signaling';

/** The agent that finds people who are worth one email: its runs and its switch. */
export function SignalScreen({ desk, state, ai }: Screen) {
  const { signal, helm, release } = state.facts;
  const works = working(state);
  const fault = state.said.signal ?? null;
  const now: Now | null = signal && {
    signal,
    scheduledSender: !!helm?.autonomy?.sender,
    ai,
    atWork: works.signal,
    radar: works.radar,
    beacon: works.beacon,
    own: works.own[0]?.name ?? null,
    reading: works.reading,
    fault,
  };
  // Helm can also say that a look found nothing to do. That belongs to its own screen.
  const unturned = state.said.helm?.problem ? state.said.helm : null;
  const ready = !!now && !now.atWork && halt(now) === null;

  return (
    <AgentScreen
      desk={desk}
      state={state}
      who="signal"
      name="Signal"
      sub={
        helm?.autonomy?.sender
          ? scheduled(helm.autonomy.sender.address) + ' Manual runs only draft emails.'
          : 'Checks audience fit before drafting link requests, contextual swaps, tool listings and partnerships.'
      }
      numbers={signal ? numbers(signal, dayOf(new Date()), now?.scheduledSender) : []}
      below={
        signal && (
          <OutreachPanel
            signal={signal}
            project={desk.project.name}
            act={desk.acts.outreach}
            check={state.facts.mail?.length ? desk.acts.mailbox : undefined}
            reading={state.doing.mailbox === true}
            failed={
              !!state.said.mailbox ||
              state.mailbox?.gmail?.ok === false ||
              state.mailbox?.resend?.ok === false
            }
          />
        )
      }
      beforeFirstRun={ready && !signal?.last && signal?.readable === true}
      said={now ? aloud(now) : fault ? { text: fault, problem: true } : null}
      more={
        now
          ? [
              ...(!signal?.drafts.length && !now.scheduledSender
                ? [
                    {
                      text: 'Your first manual search drafts up to three emails. Review or dismiss them before continuing.',
                      problem: false,
                    },
                  ]
                : []),
              ...aside(now),
            ]
          : []
      }
      action={
        <button
          type="button"
          className="button primary"
          disabled={!ready}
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
    />
  );
}
