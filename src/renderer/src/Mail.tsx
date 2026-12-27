import { useEffect, useState, type FormEvent } from 'react';
import type { Connection, Form, Sender, Service } from '../../shared/mail';
import { ABOUT, facts, gaps, KEEPING, KINDS } from './mailing';
import { More, Panel, PLAIN } from './Parts';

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
        placeholder={'Best,\nYour Name'}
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
export function typed(form: HTMLFormElement, service: Service, reuse?: Sender): Form {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  if (reuse)
    return {
      service,
      address: field('address').value,
      name: field('name').value,
      secret: '',
      reuse,
    };
  const secret = field('secret').value;
  field('secret').value = '';
  return { service, address: field('address').value, name: field('name').value, secret };
}

/** One kind of connection: what is connected, if anything, and the form that connects it. */
export function Account({
  picker,
  service,
  connection,
  busy,
  said,
  connect,
  remove,
  signature,
}: {
  picker?: {
    project: string;
    sources: Sender[];
    selected: Sender | undefined;
    choose: (sender: Sender | undefined) => void;
  };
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
  const reuse = picker?.selected;
  const identity = reuse ?? connection;
  const source = picker?.sources.findIndex((s) => s === reuse) ?? -1;
  const locked = busy !== null;
  const plain = { ...PLAIN, disabled: locked };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    connect(typed(event.currentTarget, service, reuse));
  };

  return (
    <section className="account" aria-label={kind.name}>
      <header>
        <h3>{kind.name}</h3>
        <span className={connection ? 'pill yes' : 'off'}>
          {connection ? (service === 'resend' && !picker ? 'Saved' : 'Connected') : 'Not connected'}
        </span>
      </header>
      <p className="hint">
        {service === 'resend' && !picker
          ? 'Save a key for reuse. Each project must choose it in Settings before it can use Resend.'
          : kind.about}
      </p>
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
          {picker && picker.sources.length > 0 && (
            <>
              <label htmlFor="resend-source">Resend account for {picker.project}</label>
              <select
                id="resend-source"
                value={source}
                disabled={locked}
                onChange={(event) =>
                  picker.choose(picker.sources[Number(event.currentTarget.value)])
                }
              >
                <option value={-1}>Enter a new API key</option>
                {picker.sources.map((sender, index) => (
                  <option key={index} value={index}>
                    {sender.project === null
                      ? 'App Preferences'
                      : sender.project === picker.project
                        ? 'This project'
                        : sender.project}{' '}
                    · {sender.address}
                  </option>
                ))}
              </select>
              <p className="about">
                Choose a saved key to keep its sender or enter another address the key can send
                from. Each project stores its own encrypted copy.
              </p>
            </>
          )}
          {!reuse && <p className="about">{kind.how}</p>}
          <p className="about">{KEEPING}</p>
          <label htmlFor={`${service}-address`}>{kind.address}</label>
          <input
            id={`${service}-address`}
            name="address"
            type="text"
            key={`address-${source}`}
            defaultValue={identity?.address}
            placeholder={kind.example}
            required
            {...plain}
          />
          {!reuse && (
            <>
              <label htmlFor={`${service}-secret`}>{kind.secret}</label>
              {/* React is not told what is typed here. It would keep a copy of its own. */}
              <input id={`${service}-secret`} name="secret" type="password" required {...plain} />
            </>
          )}
          <label htmlFor={`${service}-name`}>Your name, as the reader sees it (optional)</label>
          <input
            id={`${service}-name`}
            name="name"
            type="text"
            key={`name-${source}`}
            defaultValue={identity?.name}
            {...plain}
          />
          <p className="about">{kind.test}</p>
          <div className="row">
            <button type="submit" className="button" disabled={locked}>
              {picker ? 'Connect to this project' : 'Connect'}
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
          <p className="hint">
            {picker
              ? 'Remove Resend from this project only. Other projects keep their keys and senders.'
              : kind.remove}
          </p>
          <button type="button" className="button" disabled={locked} onClick={remove}>
            Remove
          </button>
        </div>
      )}
    </section>
  );
}

/** Preferences manages the reusable key. Project settings choose the active sender. */
export function Mail({
  project,
  connections,
  busy,
  said,
  connect,
  remove,
  signature,
}: {
  project?: string;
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
  const [sources, setSources] = useState<Sender[]>([]);
  const [selected, choose] = useState<Sender>();
  const added = connections?.find((c) => c.service === 'resend')?.added;
  useEffect(() => {
    if (!project) return;
    let live = true;
    choose(undefined);
    setSources([]);
    void window.gritship.mail.senders(project).then(
      (options) => {
        if (live) setSources(options);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [project, added]);
  return (
    <Panel title="Mail">
      {connections &&
        (['gmail', 'resend'] as const).map((service) => (
          <Account
            key={service}
            {...(service === 'resend' && project
              ? { picker: { project, sources, selected, choose } }
              : {})}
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
