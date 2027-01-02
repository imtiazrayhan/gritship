// GritShip itself talks to few other computers, and each place that does was judged for it: where
// it goes, what it sends, and that a page of the web cannot send it into the network of the user.
// This test reads the code of the app and names those places. A new one fails here until it was
// judged too. No request is made. The programs that the app starts, such as git and the AI tools,
// are not in it, and neither is the website: the one request of `api/` has a test of its own.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src', import.meta.url));

/** The modules that reach nobody. One that is not here is a way out until somebody judged it. */
const QUIET = new Set([
  ...['node:async_hooks', 'node:child_process', 'node:crypto', 'node:fs', 'node:os', 'node:path'],
  ...['node:stream', 'node:events', 'node:url', 'node:util', 'node:readline'],
  ...['react', 'react-dom', 'react-dom/client'],
  // It draws a screen as a text, for the tests alone.
  'react-dom/server',
  // Its ways out have names, which are below.
  'electron',
]);

/** What reaches another computer without a module of its own, in Node.js, a page and Electron. */
const NAMES = new Set([
  ...['fetch', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'XMLHttpRequest'],
  ...['RTCPeerConnection', 'sendBeacon', 'importScripts'],
  ...['autoUpdater', 'downloadURL', 'loadURL', 'openExternal', 'resolveHost', 'setProxy'],
]);

/** The ways out that a file of the app uses, by the names of its code. Its texts do not count. */
function waysOf(file: string): Set<string> {
  const text = fs.readFileSync(path.join(src, file), 'utf8');
  const ways = new Set<string>();
  const module = (name: ts.Node | undefined) => {
    if (!name || !ts.isStringLiteralLike(name)) return;
    if (!name.text.startsWith('.') && !QUIET.has(name.text)) ways.add(name.text);
  };
  const read = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && NAMES.has(node.text)) ways.add(node.text);
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) module(node.moduleSpecifier);
    if (ts.isImportDeclaration(node) && /^['"]electron['"]$/.test(node.moduleSpecifier.getText())) {
      // This one has the name of a module of Node.js, so it counts only where it comes from Electron.
      if (/\bnet\b/.test(node.importClause?.getText() ?? '')) ways.add('net of electron');
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText() === 'require')
    ) {
      module(node.arguments[0]);
    }
    ts.forEachChild(node, read);
  };
  read(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return ways;
}

const files = fs
  .readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(?:tsx?|mjs)$/.test(file) && !/\.test\.tsx?$/.test(file))
  .sort();

describe('the ways out of the app to other computers', () => {
  it('are these, in these files', () => {
    const found: Record<string, string[]> = {};
    for (const file of files) for (const way of waysOf(file)) (found[way] ??= []).push(file);

    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain('main/engine/codexFiles.mjs');
    expect(found).toEqual({
      // Pulse sends a signed assertion to Google OAuth and a read-only query to Google Search Console.
      // Both hosts are fixed and neither request follows redirects. Other uses are Resend, GitHub and autocomplete.
      fetch: [
        // GritShip's own stable release, signature and disk image. Only GitHub's asset host can follow.
        'main/download.ts',
        'main/engine/mail.ts',
        // Fixed PostHog, Stripe and Sentry API hosts only. No redirects or user-supplied origins.
        'main/engine/outcomeRequest.ts',
        'main/engine/release.ts',
        'main/engine/searchConsole.ts',
        'main/engine/suggest.ts',
      ],
      // Only isUtf8, on the bytes of files on this Mac: source files in `places.ts`, and in
      // `written.ts` the texts that a command of the site wrote in its copy. No network connection
      // is opened here.
      'node:buffer': ['main/engine/places.ts', 'main/engine/written.ts'],
      // The gate of a step, the requests for a page that a user or a site names, and what Beacon
      // gets of the live page that the owner named. Signal uses this public-only reader for publisher articles and cited contact and quotation pages.
      // Beacon uses it too, for the pages that a job on the web names as sources: one GET each, which
      // follows no redirect and sends nothing of the project.
      'node:http': ['main/engine/check.ts', 'main/engine/outer.ts', 'main/engine/seo.ts'],
      // Forge resources use exact owner-approved or built-in URLs, public DNS
      // addresses only, no redirect and matching file and notice digests.
      'node:https': ['main/engine/outer.ts', 'main/engine/resources.ts', 'main/engine/seo.ts'],
      // The second one asks for the records of the domain that the owner sends mail from.
      'node:dns': ['main/engine/domain.ts', 'main/engine/outer.ts'],
      // Speed only checks whether a host is a numeric address.
      'node:net': ['main/engine/check.ts', 'main/engine/outer.ts', 'main/engine/speed.ts'],
      // Gmail.
      imapflow: ['main/engine/mail.ts'],
      'nodemailer/lib/mail-composer': ['main/engine/mail.ts'],
      'nodemailer/lib/smtp-connection': ['main/engine/mail.ts'],
      // A page of a folder on this Mac, whose window reaches no computer. The page of the app
      // itself. And the live page that is measured.
      loadURL: ['main/camera.ts', 'main/index.ts', 'main/speed.ts'],
      resolveHost: ['main/speed.ts'],
      // These shut a way out: the first window reaches no computer, and the second one has to connect
      // through a gate.
      setProxy: ['main/camera.ts', 'main/speed.ts'],
      // Says the word of that gate to it, and asks no computer. A test below holds that.
      'net of electron': ['main/speed.ts'],
      // A link that the user pressed, in their own browser.
      openExternal: ['main/index.ts'],
    });
  });

  it('keeps project URL parsing offline and limits the speed reader to net.isIP', () => {
    for (const file of ['main/engine/project.ts', 'shared/target.ts']) {
      expect(waysOf(file), file).toEqual(new Set());
      expect(fs.readFileSync(path.join(src, file), 'utf8'), file).not.toMatch(/\bnet\.\w+/);
    }
    const speed = fs.readFileSync(path.join(src, 'main/engine/speed.ts'), 'utf8');
    expect([...new Set(speed.match(/\bnet\.\w+/g))]).toEqual(['net.isIP']);
  });

  // A page that tried got out to this Mac in two ways past the filter of requests: with
  // WebTransport, and with a call over TCP.
  it('lead through a gate for the window that measures the live page', () => {
    const code = fs
      .readFileSync(path.join(src, 'main/speed.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/ .*$/gm, '');

    expect(code).toContain('const gate = await openGate([], { any: true, says: true });');
    expect(code).toContain('proxyRules: `https=127.0.0.1:${gate.port}`,');
    expect(code).toContain("proxyBypassRules: ['<-loopback>', ...hosts].join(';'),");
    expect(code).toContain('const gate = await guard(own, page);');
    // Its word is said once, before the page is there, for a name that no computer has. The page
    // comes after it, and nothing answers a site that asks for a password.
    expect(code).toMatch(
      /net\.request\(\{ url: 'https:\/\/gate\.invalid\/', session: own \}\);\s*first\.on\('login', \(_asker, answer\) => answer\('x', gate\.pass\)\);/,
    );
    expect(code.match(/'login'/g)).toHaveLength(1);
    expect(code.match(/\bnet\./g)).toHaveLength(1);
    // Without the word each program of this Mac could use the gate while a page is measured.
    expect(code).not.toContain('.free(');
    expect(code).toContain('gate?.close();');
    expect(code).toContain("setWebRTCIPHandlingPolicy('disable_non_proxied_udp')");
  });

  // The page of a change is the code of an AI. Its window gets the files of one folder.
  it('are shut for the window that takes the pictures of a change', () => {
    const code = fs.readFileSync(path.join(src, 'main/camera.ts'), 'utf8');
    expect(code.match(/\.loadURL\([^)]*\)/g)).toEqual([
      ".loadURL('about:blank')",
      '.loadURL(HOME + encodeURI(page)',
    ]);
    expect(code).toContain('const HOME = `${SCHEME}://site`;');
    expect(code).toMatch(
      /const inside = url\.startsWith\(`\$\{HOME\}\/`\) \|\| \/\^\(\?:data\|blob\|about\):\/\.test\(url\);/,
    );
    expect(code).toMatch(/answer\(\{ cancel: !inside \}\);/);
    // A page that tried got out in these two ways past the filter of requests: with WebTransport,
    // and with a call over TCP. The policy ends the first, and the proxy that is not there the second.
    expect(code).toMatch(
      /const POLICY = `sandbox [a-z -]+; connect-src \$\{SCHEME\}: data: blob:`;/,
    );
    expect(code).toContain("'content-security-policy': POLICY,");
    expect(code).toContain(
      "const NOWHERE = { proxyRules: 'http://127.0.0.1:1', proxyBypassRules: '<-loopback>' };",
    );
    expect(code).toContain('await own.setProxy(NOWHERE);');
    expect(code).toContain("setWebRTCIPHandlingPolicy('disable_non_proxied_udp')");
    expect(code).toMatch(/if \(!file\.startsWith\(site \+ path\.sep\)\) continue;/);
  });

  it('go through the look at the address when the web names the page', () => {
    const of = (file: string) => fs.readFileSync(path.join(src, file), 'utf8');
    // The one `fetch` of a release asks GitHub, by an address that stands in the code.
    expect(of('main/engine/release.ts').match(/\bfetch\(/g)).toHaveLength(1);
    expect(of('main/engine/release.ts')).toMatch(
      /function online\(url = 'https:\/\/github\.com\/'[^]*?await fetch\(url, \{\s*method: 'HEAD',\s*redirect: 'manual'/,
    );
    // An engine that sends the app on to another address is not followed: its answer comes as it is.
    expect(of('main/engine/suggest.ts')).toMatch(/await get\(url, \{ redirect: 'manual'/);
  });
});
