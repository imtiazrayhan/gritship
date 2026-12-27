// Reads HTML that a stranger wrote: the page of a mail, and the page of a website. It is taken
// apart into tags and words and never shown as a page. It can be cut off anywhere, and it can be
// made to hold up whoever reads it, so each letter is looked at a fixed number of times.

/** One piece of a page, in the order of the page. */
export type Piece =
  /** `of` is the element that the browser does not read as HTML inside, such as a script. */
  | { kind: 'words'; words: string; of: string | null }
  | { kind: 'open'; name: string; at: Readonly<Record<string, string>> }
  | { kind: 'close'; name: string };

/** The elements in which a `<` begins no tag. Each one ends at its own closing tag alone. */
const RAW = new Set(['script', 'style', 'title', 'textarea', 'iframe', 'noembed', 'noframes']);

/** The names of the letters from U+00A0 to U+00FF, in their order. */
const LATIN =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const NAMED = new Map<string, string>([
  ...LATIN.split(' ').map((name, n) => [name, String.fromCodePoint(0xa0 + n)] as const),
  ...Object.entries({
    ...{ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" },
    ...{ ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚' },
    ...{ bdquo: '„', hellip: '…', bull: '•', euro: '€', trade: '™', rarr: '→', larr: '←' },
    ...{ zwnj: '\u200c', zwj: '\u200d', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009' },
  }),
]);

/** Words of a page with the letters that are written as codes. A code that nobody knows stays. */
export const uncoded = (words: string) =>
  words.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]{1,7}));/gi,
    (code, ten?: string, sixteen?: string, name?: string) => {
      if (name) return NAMED.get(name) ?? code;
      const letter = ten ? parseInt(ten, 10) : parseInt(sixteen ?? '', 16);
      const none = !letter || letter > 0x10ffff || (letter >= 0xd800 && letter <= 0xdfff);
      return none ? '\ufffd' : String.fromCodePoint(letter);
    },
  );

/** The pieces of a page. What is cut off in the middle of a tag is left out. */
export function* pieces(html: string): Generator<Piece> {
  const tag = /<(?:(!--)|([!?])|(\/?)([a-z][^\s/>]*))/gi;
  const attribute =
    /[\s/]*([^\s/>=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)))?/y;
  let from = 0;
  for (;;) {
    tag.lastIndex = from;
    const next = tag.exec(html);
    const words = html.slice(from, next?.index);
    if (words) yield { kind: 'words', words: uncoded(words), of: null };
    if (!next) return;
    const [begun, comment, other, closing, named = ''] = next;
    from = next.index + begun.length;
    if (comment || other) {
      const end = html.indexOf(comment ? '-->' : '>', from);
      if (end < 0) return;
      from = end + (comment ? 3 : 1);
      continue;
    }
    const name = named.toLowerCase();
    const at: Record<string, string> = {};
    for (;;) {
      attribute.lastIndex = from;
      const one = attribute.exec(html);
      if (!one) break;
      from = attribute.lastIndex;
      const [, key = '', double, single, bare] = one;
      // As in a browser, the first one counts.
      if (!Object.hasOwn(at, key.toLowerCase())) {
        at[key.toLowerCase()] = uncoded(double ?? single ?? bare ?? '').trim();
      }
    }
    const end = html.indexOf('>', from);
    if (end < 0) return;
    from = end + 1;
    yield closing ? { kind: 'close', name } : { kind: 'open', name, at };
    if (closing || !RAW.has(name)) continue;
    const last = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
    last.lastIndex = from;
    const stop = last.exec(html)?.index ?? html.length;
    const inside = html.slice(from, stop);
    if (inside) {
      const coded = name === 'title' || name === 'textarea';
      yield { kind: 'words', words: coded ? uncoded(inside) : inside, of: name };
    }
    from = stop;
  }
}

/** The elements that begin a line of their own. */
const LINES = new Set(
  'address article aside blockquote br caption dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tr ul'.split(
    ' ',
  ),
);

/**
 * The words of a page, line by line, without its tags, its styles and its scripts. A page can hide
 * words from who looks at it. They are here too: whether a style hides them only a browser can tell.
 */
export function wordsOf(html: string): string {
  const lines = [''];
  for (const piece of pieces(html)) {
    if (piece.kind === 'words') {
      if (!piece.of) lines.push((lines.pop() ?? '') + piece.words.replace(/[\t\n\f\r ]+/g, ' '));
    } else if (LINES.has(piece.name)) lines.push('');
    // The cells of a row stand beside each other.
    else if (piece.name === 'td' || piece.name === 'th') lines.push(`${lines.pop() ?? ''} `);
  }
  return lines
    .map((line) => line.replace(/ +/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
