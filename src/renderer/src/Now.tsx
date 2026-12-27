import type { Who } from '../../shared/acting';
import { deeds } from './acting';
import type { State } from './desk';

/**
 * One line for each agent whose AI tool says what it does now: "Forge reads src/a.ts." With
 * `only`, the line of that agent alone. Nothing is drawn while no tool says anything.
 */
export function Now({ state, only }: { state: State; only?: Who }) {
  const lines = deeds(state, only);
  if (!lines.length) return null;
  return (
    // Not read aloud: it changes several times a second.
    <div className="told" aria-live="off">
      {lines.map(({ who, name, does, on }) => (
        <p key={who} className="note">
          {name} {does}
          {on && (
            <>
              {' '}
              <code>{on}</code>
            </>
          )}
          .
        </p>
      ))}
    </div>
  );
}
