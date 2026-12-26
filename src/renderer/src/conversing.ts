// What the screens say about the Mailbox of a project: the conversations in the mail of the user
// that name it, and why none shows. Words only, so they can be tested without a window. Which
// mail belongs to a project is decided in the engine, in mailbox.ts.
import type { Message, Service, Unlisted, Unopened } from '../../shared/mail';
import { KINDS } from './mailing';
import { UNREAD } from './serving';

/** What names one conversation among those of both services, for what the page keeps of it. */
export const keyOf = (service: Service, id: string): string => `${service}/${id}`;

/** What the Mailbox reads and what it leaves alone, for the user who wants to know. */
export const ABOUT =
  'The Mailbox shows the mail of the last 30 days in your Gmail inbox that names this product or the host of its site, in the subject or in the text. GritShip reads it when you open this screen. It keeps no mail on this Mac and gives none to an agent. It changes nothing in Gmail, so a mail that you read here stays unread there. It shows a mail as plain text, without its attachments.';

/** Said while the mail is read, when there is nothing to show yet. */
export const READING = 'GritShip reads your mail…';

/** Said to a user who connected no mail. */
export const UNCONNECTED =
  'Connect Gmail to see the mail that names this product here. GritShip reads it with the app password that you give.';

/** Said of a connection in which no mail names the product. */
export const NONE = 'No mail of the last 30 days in your inbox names this product.';

/** Said when a conversation could not be opened in the browser. */
export const UNSHOWN = 'GritShip could not open this conversation in your browser.';

/** Why the Mailbox shows no conversation of a service. */
export function unlisted(service: Service, why: Unlisted): string {
  const { name } = KINDS[service];
  switch (why) {
    case 'limit':
      return `${name} gives no mail to GritShip now. Your account may have reached a limit. Try again later.`;
    case 'restricted':
      return `This API key of ${name} may only send, so GritShip can read no mail with it.`;
    default:
      return UNREAD[why];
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
