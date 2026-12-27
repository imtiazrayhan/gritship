import { useEffect, useState } from 'react';
import type { AiState } from '../../shared/ai';
import type { Connection, Form, Service } from '../../shared/mail';
import type { Prefs } from '../../shared/prefs';
import { agyCard, claudeCard } from './cards';
import { Mail } from './Mail';
import { snag } from './mailing';
import { Columns, Head, Panel, Switch } from './Parts';
import { hashOf } from './route';
import { Readiness } from './ToolsScreen';
import './settings.css';

const words = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** App-wide preferences shared across every project: notifications, mail accounts, and AI tools. */
export function PreferencesScreen({
  ai,
  initialPrefs = null,
  initialMail = null,
}: {
  ai: AiState;
  initialPrefs?: Prefs | null;
  initialMail?: Connection[] | null;
}) {
  const [prefs, setPrefs] = useState<Prefs | null>(initialPrefs);
  const [mail, setMail] = useState<Connection[] | null>(initialMail);
  const [busyMail, setBusyMail] = useState<Service | null>(null);
  const [mailSaid, setMailSaid] = useState<{ at: Service; text: string } | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (initialPrefs === null && window.gritship?.prefs) {
      void window.gritship.prefs
        .known()
        .then(setPrefs)
        .catch(() => {});
    }
    if (initialMail === null && window.gritship?.mail) {
      void window.gritship.mail
        .known()
        .then(setMail)
        .catch(() => {});
    }
  }, [initialPrefs, initialMail]);

  const toggleNotifications = async (on: boolean) => {
    setSavingPrefs(true);
    try {
      setPrefs(await window.gritship.prefs.notifications(on));
    } finally {
      setSavingPrefs(false);
    }
  };

  const connect = async (form: Form) => {
    setBusyMail(form.service);
    setMailSaid(null);
    try {
      const done = await window.gritship.mail.connect(form);
      const older = mail?.some((c) => c.service === form.service) === true;
      if (done.ok) setMail(done.connections);
      else setMailSaid({ at: form.service, text: snag(form.service, done.why, older) });
    } catch (error) {
      setMailSaid({ at: form.service, text: words(error) });
    } finally {
      setBusyMail(null);
    }
  };

  const remove = async (service: Service) => {
    setBusyMail(service);
    setMailSaid(null);
    try {
      setMail(await window.gritship.mail.remove(service));
    } catch (error) {
      setMailSaid({ at: service, text: words(error) });
    } finally {
      setBusyMail(null);
    }
  };

  const signature = async (service: Service, text: string) => {
    setBusyMail(service);
    setMailSaid(null);
    try {
      setMail(await window.gritship.mail.signature(service, text));
    } catch (error) {
      setMailSaid({ at: service, text: words(error) });
    } finally {
      setBusyMail(null);
    }
  };

  return (
    <>
      <Head
        title="App preferences"
        sub="Shared across all projects on this Mac: notifications, mail accounts, and AI tools."
      />
      <Columns
        wide={
          <>
            <Panel title="Notifications">
              <div className="body">
                {prefs && (
                  <Switch
                    title="Desktop notifications"
                    words="Notify when Forge opens a PR, a live release fails, Helm asks a question, Signal writes drafts, or agy waits for its limits test."
                    label="Enable macOS desktop notifications"
                    on={prefs.notifications}
                    locked={savingPrefs}
                    turn={(on) => void toggleNotifications(on)}
                  />
                )}
              </div>
            </Panel>
            <Mail
              connections={mail}
              busy={busyMail}
              said={mailSaid}
              connect={(form) => void connect(form)}
              remove={(service) => void remove(service)}
              signature={(service, text) => void signature(service, text)}
            />
          </>
        }
        side={
          <Panel title="AI tools">
            <dl className="pairs ends">
              {[claudeCard(ai.claude), agyCard(ai.agy)].map((card) => (
                <div key={card.name}>
                  <dt>{card.name}</dt>
                  <dd>
                    <Readiness card={card} />
                  </dd>
                </div>
              ))}
            </dl>
            <a className="foot" href={hashOf({ at: 'tools' })}>
              Open AI tools &amp; usage
            </a>
          </Panel>
        }
      />
    </>
  );
}
