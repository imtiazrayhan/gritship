import { useEffect, useState } from 'react';
import type { AiState } from '../../shared/ai';
import type { Connection, Form, Service } from '../../shared/mail';
import type { Prefs } from '../../shared/prefs';
import { words } from './desk';
import { Mail } from './Mail';
import { BROKEN, snag } from './mailing';
import { Columns, Head, Panel, Said, Switch } from './Parts';
import { trouble } from './reading';
import { hashOf } from './route';
import { ToolList } from './ToolsScreen';
import './settings.css';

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
  /** Why the last turn of the switch was not saved. */
  const [prefsSaid, setPrefsSaid] = useState<string | null>(null);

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

  // The menu bar has the switch too. What names a project is no change of the preferences.
  useEffect(
    () =>
      window.gritship?.events?.onChanged((project) => {
        if (project !== null) return;
        void window.gritship.prefs
          .known()
          .then(setPrefs)
          .catch(() => {});
      }),
    [],
  );

  const toggleNotifications = async (on: boolean) => {
    setSavingPrefs(true);
    setPrefsSaid(null);
    try {
      setPrefs(await window.gritship.prefs.notifications(on));
    } catch (error) {
      setPrefsSaid(trouble('failed', words(error)));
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

  // `busyMail` stands for a sign-in, and the card says so. These two are done at once.
  const remove = async (service: Service) => {
    setMailSaid(null);
    try {
      setMail(await window.gritship.mail.remove(service));
    } catch {
      setMailSaid({ at: service, text: BROKEN });
    }
  };

  const signature = async (service: Service, text: string) => {
    setMailSaid(null);
    try {
      setMail(await window.gritship.mail.signature(service, text));
    } catch {
      setMailSaid({ at: service, text: BROKEN });
    }
  };

  return (
    <>
      <Head
        title="App preferences"
        sub="Shared across all projects on this Mac: notifications, Gmail and AI tools. Choose Resend separately in each project."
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
                <Said line={prefsSaid ? { text: prefsSaid, problem: true } : null} />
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
            <ToolList ai={ai} />
            <a className="foot" href={hashOf({ at: 'tools' })}>
              Open AI tools &amp; usage
            </a>
          </Panel>
        }
      />
    </>
  );
}
