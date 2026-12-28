// What the screens say about the Mailbox of a project: the conversations in the mail of the user
// that name it, and why none shows. Words only, so they can be tested without a window. Which
// mail belongs to a project is decided in the engine, in mailbox.ts.
import {
  ANSWER,
  type Message,
  type Service,
  type Unanswered,
  type Undrafted,
  type Unlisted,
  type Unopened,
} from '../../shared/mail';
import { KINDS } from './mailing';
import { UNREAD } from './serving';

/** What names one conversation among those of both services, for what the page keeps of it. */
export const keyOf = (service: Service, id: string): string => `${service}/${id}`;

/** What the Mailbox reads and what it leaves alone, for the user who wants to know. */
export const ABOUT: readonly string[] = [
  'The Mailbox shows the 30 newest conversations of each service at most. Gmail looks for your product or site in the inbox over the last 30 days. Resend checks only the inbox matching this project’s Resend sender over the same period and requires full access. A Resend inbox on your project’s domain can include mail without a product mention. Both services can also show verified Signal threads, even when the reply does not name the product.',
  'GritShip reads mail when you open Mailbox, check for new mail or request a follow-up. You can turn on background checks in Mailbox settings. Reading here leaves Gmail unread. The blue dot marks mail you have not opened here that the service has not marked read. Support uses subject keywords and your own marks.',
  'Message text stays in memory. This Mac keeps local marks, conversation and task IDs, outreach results and approved facts. When you add a task, the text you approve goes to the board where agents can read it.',
  'When you request a summary, draft or rewrite, GritShip checks the conversation again and asks one low-cost model. A summary uses the subject and excerpts from the displayed messages. Drafts and rewrites use the subject, excerpts from up to four messages, the project name, description and audience, any approved public facts and your reply instructions. A rewrite also shares the current answer. Your private product brief stays out.',
  'You can preview a rewrite before accepting it and add the sending account’s signature. GritShip keeps your mail and unsent answers in memory. Your AI tool may keep its own record.',
  'Review and edit the text before you press “Send answer”. Only that button sends your answer, as plain text from your Gmail address or your Resend inbox. Gmail or Resend keeps it with your sent mail.',
];

/** Said while the mail is read, when there is nothing to show yet. */
export const READING = 'GritShip reads your mail…';

/** Said to a user who connected no mail. */
export const UNCONNECTED =
  'Connect Gmail or Resend to see the mail of this product here. GritShip reads it with the app password or the API key that you give.';

/** Said of a connection that holds no mail of the product. */
export const none = (service: Service): string =>
  service === 'gmail'
    ? 'No mail of the last 30 days in your inbox names this product.'
    : 'No conversation of the last 30 days in your selected Resend inbox belongs to this product.';

/** Said when a conversation could not be opened in the browser. */
export const UNSHOWN = 'GritShip could not open this conversation in your browser.';

/** Why GritShip read nothing at Resend, where the words for Gmail do not fit. */
const RESEND: Partial<Record<Unlisted, string>> = {
  none: 'Resend is not connected any more. Go to Settings and connect it.',
  locked:
    'GritShip could not read the API key. The key for it is in your keychain. If macOS asks whether GritShip may use the keychain, allow it. If that does not help, go to Settings and connect Resend again.',
  signin:
    'Resend did not take the API key. Look at resend.com/api-keys whether the key is there. You can connect Resend again in Settings.',
  offline: 'GritShip got no connection to Resend.',
  late: 'Resend did not finish within a minute.',
  certificate:
    'The connection did not prove that it leads to Resend, so GritShip did not use it. Something in your network can stand in between.',
  failed: 'GritShip could not read the selected Resend inbox, and cannot tell why.',
};

/** Why the Mailbox shows no conversation of a service. */
export function unlisted(service: Service, why: Unlisted): string {
  const { name } = KINDS[service];
  switch (why) {
    case 'limit':
      return `${name} gives no mail to GritShip now. Your account may have reached a limit. Try again later.`;
    case 'restricted':
      return 'This API key of Resend may only send, so GritShip can read no mail with it. To see your selected Resend inbox here, make a key with full access at resend.com/api-keys, and connect Resend again in Settings. You can still send with this key.';
    default:
      return (service === 'resend' && RESEND[why]) || UNREAD[why];
  }
}

/** Why a conversation does not show. */
export const unopened = (service: Service, why: Unopened): string =>
  why === 'gone'
    ? 'This conversation is not in the Mailbox of this project.'
    : unlisted(service, why);

/** Who a mail is from, as a row says it. The words of a stranger, or what stands in for them. */
export const whom = ({ name, address }: Pick<Message, 'name' | 'address'>): string =>
  name || address || 'A sender whose name does not show';

/** What a conversation is about, as its title says it. */
export const about = (subject: string): string => subject || 'No subject';

/** Said while an answer is on its way. */
export const sending = (service: Service): string =>
  `GritShip gives your answer to ${KINDS[service].name}…`;

/** Said when the service took an answer. `to` is the address that it went to. */
export const sent = (to: string): string => `Your answer went to ${to}.`;

/** Said in place of the form, in a conversation without a person to answer. */
export const NOBODY = 'No mail in this conversation has an address that an answer can go to.';

export function undrafted(service: Service, why: Undrafted): string {
  switch (why) {
    case 'ai':
      return 'No low-cost model is available. Check your AI tools or write your own answer.';
    case 'later':
      return 'GritShip could not complete this request. Try again or write your own answer.';
    case 'busy':
      return 'An AI request is already in progress for this conversation.';
    case 'changed':
      return 'This conversation changed. Review the latest mail before trying again.';
    case 'nobody':
      return NOBODY;
    default:
      return unopened(service, why);
  }
}

/** Why GritShip did not send an answer, or why nobody can tell. */
export function unanswered(service: Service, why: Unanswered): string {
  const not = (text: string) => `The answer was not sent. ${text}`;
  const { name } = KINDS[service];
  switch (why) {
    case 'busy':
      return 'An answer in this conversation is on its way.';
    case 'unsure':
      return `GritShip cannot tell whether your answer went out. No clear answer came from ${name}. Look ${service === 'gmail' ? 'in the Sent folder of Gmail' : 'at your emails at resend.com/emails'} before you send it again.${service === 'gmail' ? '' : ' For 24 hours, Resend does not send the same words to the same mail a second time.'}`;
    case 'changed':
      return not(
        'A newer mail came into this conversation, and an answer would now go to another address. Read it, then send your answer.',
      );
    case 'nobody':
      return not(NOBODY);
    case 'draft':
      return not(
        `Its text cannot go into an email as it is. It is empty, it has more than ${ANSWER.toLocaleString('en-US')} letters, or it holds a sign that no mail can carry.`,
      );
    case 'refused':
      return not(`${name} refused it. Look at the words, or answer from your own mail program.`);
    case 'sender':
      return not(
        `${name} does not let you send from your address. Look at resend.com/domains whether the domain of the address is verified.`,
      );
    case 'limit':
      return not(
        `${name} takes no email from you now. Your account may have reached a limit. Try again later.`,
      );
    case 'offline':
      return not(
        `GritShip got no connection to ${name}. Check your internet connection, then try again.`,
      );
    case 'failed':
      return not('GritShip cannot tell why.');
    default:
      return not(unopened(service, why));
  }
}
