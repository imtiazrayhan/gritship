import { useState, type FormEvent } from 'react';
import type { Connection, Form, Service } from '../../shared/mail';
import { ABOUT, facts, gaps, KEEPING, KINDS } from './mailing';
import { More, Panel } from './Parts';

/** Default sign-off editor for a connected mail account. */
function Signature({
  service,
  saved,
  locked,
  save,
}: {
  service: Service;
  saved: string;
  locked: boolean;
  save: (text: string) => void;
}) {
  const [text, setText] = useState(saved);
  const dirty = text.trim() !== saved.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(text);
  };
  return (
    <form className="words" onSubmit={submit}>
      <label htmlFor={`${service}-signature`}>Default email signature (optional)</label>
      <textarea
        id={`${service}-signature`}
        rows={2}
        maxLength={300}
        value={text}
        placeholder="Best,\nYour Name"
        onChange={(event) => setText(event.target.value)}
        disabled={locked}
      />
      <div className="row">
        <button type="submit" className="button" disabled={locked || !dirty}>
          Save signature
        </button>
      </div>
    </form>
  );
}

/**
 * What the user typed, for the app. The secret is taken out of its field here, so that it stands
 * on the page no longer than until the press. Nothing else of the page keeps it.
 */
export function typed(form: HTMLFormElement, service: Service): Form {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const secret = field('secret').value;
  field('secret').value = '';
  return { service, address: field('address').value, name: field('name').value, secret };
}

/** One kind of connection: what is connected, if anything, and the form that connects it. */
export function Account({
  service,
  connection,
  busy,
  said,
  connect,
  remove,
  signature,
}: {
  service: Service;
  connection: Connection | null;
  /** The kind that is being connected at this moment, or null. */
  busy: Service | null;
  /** Why the last try did not work, when it did not. */
  said: string | null;
  connect: (form: Form) => void;
  remove: () => void;
  signature?: (text: string) => void;
}) {
  const kind = KINDS[service];
  const locked = busy !== null;
  const plain = { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', disabled: locked };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    connect(typed(event.currentTarget, service));
  };

  return (
    <section className="account" aria-label={kind.name}>
      <header>
        <h3>{kind.name}</h3>
        <span className={connection ? 'pill yes' : 'off'}>
          {connection ? 'Connected' : 'Not connected'}
        </span>
      </header>
      <p className="hint">{kind.about}</p>
      {connection && (
        <dl className="pairs">
          {facts(connection).map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {connection && kind.open && <p className="about">{kind.open}</p>}
      {connection &&
        gaps(connection).map(({ text, problem }) => (
          <p key={text} className={problem ? 'note problem' : 'note'}>
            {text}
          </p>
        ))}
      {/* A new connection closes the form, and the form begins with what is connected now. */}
      <details className="shut" key={connection?.added}>
        <summary>{connection ? 'Connect again' : `Connect ${kind.name}`}</summary>
        <form className="words" autoComplete="off" onSubmit={submit}>
          <p className="about">{kind.how}</p>
          <p className="about">{KEEPING}</p>
          <label htmlFor={`${service}-address`}>{kind.address}</label>
          <input
            id={`${service}-address`}
            name="address"
            type="text"
            defaultValue={connection?.address}
            placeholder={kind.example}
            required
            {...plain}
          />
          <label htmlFor={`${service}-secret`}>{kind.secret}</label>
          {/* React is not told what is typed here. It would keep a copy of its own. */}
          <input id={`${service}-secret`} name="secret" type="password" required {...plain} />
          <label htmlFor={`${service}-name`}>Your name, as the reader sees it (optional)</label>
          <input
            id={`${service}-name`}
            name="name"
            type="text"
            defaultValue={connection?.name}
            {...plain}
          />
          <p className="about">{kind.test}</p>
          <div className="row">
            <button type="submit" className="button" disabled={locked}>
              Connect
            </button>
          </div>
        </form>
      </details>
      <div aria-live="polite">
        {busy === service && <p className="note">{kind.wait}</p>}
        {said && <p className="note problem">{said}</p>}
      </div>
      {connection && signature && (
        <Signature
          key={connection.signature ?? ''}
          service={service}
          saved={connection.signature ?? ''}
          locked={locked}
          save={signature}
        />
      )}
      {connection && (
        <div className="remove">
          <p className="hint">{kind.remove}</p>
          <button type="button" className="button" disabled={locked} onClick={remove}>
            Remove
          </button>
        </div>
      )}
    </section>
  );
}

/** The mail connections of the user. They belong to no project, so each one shows the same. */
export function Mail({
  connections,
  busy,
  said,
  connect,
  remove,
  signature,
}: {
  /** Null until the app said which there are. */
  connections: readonly Connection[] | null;
  /** The kind that is being connected at this moment, or null. */
  busy: Service | null;
  /** Why something that the user asked for did not work, and for which kind. */
  said: { at: Service; text: string } | null;
  connect: (form: Form) => void;
  remove: (service: Service) => void;
  signature?: (service: Service, text: string) => void;
}) {
  return (
    <Panel title="Mail">
      {connections &&
        (['gmail', 'resend'] as const).map((service) => (
          <Account
            key={service}
            service={service}
            connection={connections.find((one) => one.service === service) ?? null}
            busy={busy}
            said={said?.at === service ? said.text : null}
            connect={connect}
            remove={() => remove(service)}
            signature={signature ? (text) => signature(service, text) : undefined}
          />
        ))}
      <div className="body more">
        <More title="What a mail connection is for">
          <p className="about">{ABOUT}</p>
        </More>
      </div>
    </Panel>
  );
}
