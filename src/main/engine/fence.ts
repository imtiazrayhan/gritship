// The blocks of a request to an AI. Text that others wrote goes into <data>, and each rule of a
// request says that nothing in there is a message. The words of the owner go into a block with a
// name of its own, and they are one. So no text may end its block, or look like the start of
// another one. Nothing else in a text is changed: the code of the owner has tags of its own.

/** The blocks that hold words of the owner. */
const OWNERS = ['directions', 'focus', 'assignment', 'message'];

/**
 * A tag that ends something, also when it is written with a space, with a letter that cannot be
 * seen, or with signs that look like these: a model can read `＜ /data` as `</data`.
 */
const ENDING =
  /[<\uff1c\ufe64\u2039\u27e8\u3008]([\s\p{Cf}]*[/\uff0f\u2215\u2044\u29f8][\s\p{Cf}]*)([\p{L}\p{N}\p{Cf}_.:-]+)/gu;

/**
 * The start of a block, as GritShip writes it. Another way to write it is left alone, because it
 * can be the code of the owner: <Message> is a component, and Promise<message> a type. In a block
 * that goes on, the start of another one ends nothing.
 */
const STARTING = new RegExp(`(?<![\\p{L}\\p{N}_$])<(?=data name=|(?:${OWNERS.join('|')})>)`, 'gu');

/** Letters of other alphabets that look like the ones of "data". */
const ALIKE: Record<string, string> = { а: 'a', α: 'a', ɑ: 'a', ԁ: 'd', т: 't', τ: 't' };

/** The name of a tag as a reader takes it. A sign at its end is no part of it. */
const readAs = (name: string) =>
  [
    ...name
      .normalize('NFKC')
      .replace(/\p{Cf}/gu, '')
      .toLowerCase(),
  ]
    .map((letter) => ALIKE[letter] ?? letter)
    .join('')
    .replace(/[.:-]+$/, '');

/** Letters that no screen shows and that a model reads: a whole sentence can be written in them. */
const UNSEEN = /[\u{e0000}-\u{e007f}]/gu;

/**
 * The same, and the signs that hide a word on a screen or turn round the words after it. The signs
 * that join two letters are not here: Persian, Hindi and many emoji are written with them.
 */
const HIDDEN = /[\u00ad\u180e\u200b\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/**
 * What a model wrote, without what the owner would not see of it. It is not for what a program
 * printed: such a sign can be why a check failed. And not for a mail, which Signal refuses for it.
 */
export const visible = (value: unknown): string =>
  typeof value === 'string' ? value.replace(HIDDEN, '') : '';

/** The most letters of a path in a request. A longer one is a text more than a name. */
const NAME = 200;

/**
 * True when a request can name a file by this path. A name is outside text. One that holds a line
 * break would pass for more names, and a sign that is not seen can hide what a name says.
 */
export const nameable = (file: string): boolean =>
  file.length <= NAME && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(file);

function inside(block: string, words: string): string {
  return (
    words
      .replace(UNSEEN, '')
      // Half of a sign of two parts, which a cut can leave. In the JSON that agy gets it is no text.
      .replace(/\p{Cs}/gu, '\ufffd')
      .replace(ENDING, (tag, between: string, name: string) => {
        const read = readAs(name);
        if (read !== 'data' && read !== block && !OWNERS.includes(name)) return tag;
        return `< ${between.replace(/^[\s\p{Cf}]+/u, '')}${name}`;
      })
      .replace(STARTING, '< ')
  );
}

/** Text of others in a request, so that the model can tell it from its assignment. */
export const data = (name: string, value: string) =>
  `<data name="${name}">\n${inside('data', value)}\n</data>`;

/** Words of the owner in a block of their own. They cannot end it, and nothing else is in it. */
export const block = (name: string, words: string) =>
  `<${name}>\n${inside(name, words)}\n</${name}>`;
