// What the screens say about the mail connections of the user: Gmail and Resend. Words only, so
// they can be tested without a window. What is said of a draft that goes out through one is in
// signaling.ts.
import type { Connection, Lack, Service, Unconnected } from '../../shared/mail';
import type { Line } from './beaconing';
import { moment } from './planning';

// Where a secret comes from. The page opens no address, so the user copies it into a browser.
const GOOGLE = 'Google makes one at myaccount.google.com/apppasswords.';
const RESEND = 'Resend makes one at resend.com/api-keys.';

/** What the screen says of each kind of connection. */
export interface Kind {
  name: string;
  about: string;
  /** What the user needs, and where it comes from. */
  how: string;
  /** The names of the two fields that both kinds have, and an address as an example. */
  address: string;
  example: string;
  secret: string;
  /** Whether GritShip tests the secret before it keeps it. */
  test: string;
  /** What stays open once it is connected, if anything does. */
  open: string | null;
  /** Said while the app is asked to connect. */
  wait: string;
  /** What "Remove" does, and what it leaves with the service. */
  remove: string;
}

export const KINDS: Record<Service, Kind> = {
  gmail: {
    name: 'Gmail',
    about:
      'Sends from your Gmail address. GritShip can also read mail through it: for the Mailbox of a project, and for agents of your own.',
    how: `You need an app password of Google. It has 16 letters, and it is not the password of your account. ${GOOGLE} Your account must use 2-Step Verification for that.`,
    address: 'Your Gmail address',
    example: 'you@gmail.com',
    secret: 'App password',
    test: 'GritShip signs in to Gmail once to test it, and sends nothing.',
    open: null,
    wait: 'GritShip signs in to Gmail…',
    remove:
      '"Remove" deletes the app password from this Mac. It stays valid at Google until you delete it there.',
  },
  resend: {
    name: 'Resend',
    about:
      'Choose a sender for this project. With read access, Mailbox checks only the Resend inbox matching this address.',
    how: `You need an API key of Resend. ${RESEND} A key that may only send is enough to send. To read the selected inbox in Mailbox, the key needs full access, and such a key can change everything in your Resend account. The sender address must be on a domain that you verified at resend.com/domains.`,
    address: 'Sender address',
    example: 'you@your-product.com',
    secret: 'API key',
    test: 'GritShip cannot test the key without sending an email. The first email that you send shows whether it works.',
    open: 'GritShip did not test this key when you connected it. The first email that you send shows whether it works.',
    wait: 'GritShip stores the key…',
    remove:
      'Remove this saved key from App Preferences. Projects keep their copies. Revoke the key at Resend to stop all use.',
  },
};

/** What a mail connection is for, said above both. */
export const ABOUT =
  'Connect Gmail or Resend to send the drafts of Signal from GritShip. This is optional: without it you send a draft from your own mail program. Through Gmail, GritShip can also read the mails that name a product. It shows them to you in the Mailbox of a project, when you open that screen. An agent of your own gets them only where you switch Gmail on for a project and choose it for the agent. With Resend, Mailbox reads only the selected sender’s inbox when the key allows it. Gmail is shared across projects. Resend is optional for each project.';

/** What happens with a secret, said before the user gives one. */
export const KEEPING =
  'GritShip encrypts an app password or an API key before it stores it on this Mac. The key for that is in your keychain. GritShip sends the secret only to the service that it is for, and gives it to no AI.';

/** Said when the app did not answer, or could not do what it was asked. */
export const BROKEN = 'That did not work. Try again.';

/** Why nothing was connected. `older` is true when there is a connection of this kind. */
export function snag(service: Service, why: Unconnected, older: boolean): string {
  return `${reason(service, why)} ${older ? 'Your older connection stays as it was.' : 'Nothing was stored.'}`;
}

function reason(service: Service, why: Unconnected): string {
  const { name } = KINDS[service];
  const gmail = service === 'gmail';
  switch (why) {
    case 'changed':
      return 'The saved Resend key changed. Reopen Settings and choose a key again.';
    case 'address':
      return 'GritShip cannot send from this address. Write one email address, such as you@example.com.';
    case 'name':
      return 'The name cannot have any of these signs in it: < > " \\. Write it without them.';
    case 'form':
      return gmail
        ? `This is not an app password, so GritShip did not send it to Gmail. An app password has 16 letters. ${GOOGLE}`
        : `This is not an API key of Resend. A key begins with re_. ${RESEND}`;
    case 'keychain':
      return `GritShip could not encrypt the ${gmail ? 'app password' : 'API key'} with your keychain. If macOS asks whether GritShip may use the keychain, allow it. Then try again.`;
    case 'file':
      return 'Check the mail.json file for this connection. It is a link or other users can change it.';
    case 'signin':
      return gmail
        ? `Gmail did not take this sign-in. Usually what you typed is not an app password, or 2-Step Verification is off. ${GOOGLE} Check the address too.`
        : 'Resend did not take this API key.';
    case 'sender':
      return `${name} does not let you send from this address.`;
    case 'limit':
      return `${name} takes no sign-in from you now. Try again later.`;
    case 'refused':
      return `${name} refused the connection. Try again later.`;
    case 'offline':
      return `GritShip got no connection to ${name}. Check your internet connection, then try again.`;
    case 'certificate':
      return `The connection did not prove that it leads to ${name}, so GritShip did not use it. Something in your network can stand in between. Try another network.`;
    case 'unsure':
      return `${name} gave no clear answer. Try again.`;
    case 'failed':
      return BROKEN;
  }
}

/** What each record that the domain of a sender lacks means for the emails of the user. */
export function gaps({ address, lacks = [] }: Connection): Line[] {
  const domain = `The domain ${address.slice(address.lastIndexOf('@') + 1)}`;
  const lines: Record<Lack, Line> = {
    dkim: {
      text: `${domain} has no DKIM record of Resend, and Resend needs it to send from this domain. Add the records that you find at resend.com/domains.`,
      problem: true,
    },
    mx: {
      text: `${domain} has no MX record, so answers to your emails can get lost. Add the one of the service that receives your mail.`,
      problem: false,
    },
    dmarc: {
      text: `${domain} has no DMARC record. With one, a mail server can tell your emails from false ones that use your domain. Resend says how to add it at resend.com/docs/dashboard/domains/dmarc.`,
      problem: false,
    },
  };
  return lacks.map((lack) => lines[lack]);
}

/** What the screen shows about a connection. Its signature has a field of its own there. */
export function facts(connection: Connection, zone?: string): { label: string; value: string }[] {
  const { address, name, added } = connection;
  return [
    { label: 'Address', value: address },
    ...(name ? [{ label: 'Name', value: name }] : []),
    { label: 'Connected', value: moment(added, zone) },
  ];
}
