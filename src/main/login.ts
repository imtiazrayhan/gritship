// "Start GritShip when I log in". The switch is one file, a launch agent: macOS reads it at login
// and starts what it names. GritShip writes the file and removes it, and asks macOS for nothing.
// The app has no Apple Developer ID, and a launch agent works without one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The id of the app, as electron-builder.yml has it. */
export const APP_ID = 'com.gritship.app';

/** With this argument GritShip opens no window. macOS gives it at login. */
const HIDDEN = '--hidden';

/** True when GritShip was started without a window. No other argument means anything to it. */
export const startsHidden = (argv: readonly string[]): boolean => argv.includes(HIDDEN);

/** Where macOS looks at login for what this user wants started. */
export const agentFile = (home = os.homedir()): string =>
  path.join(home, 'Library', 'LaunchAgents', `${APP_ID}.plist`);

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The text of the launch agent that starts a program of GritShip at login, once and hidden. */
export function agentFor(program: string): string {
  // Interactive: macOS slows down what a launch agent starts, unless it is marked as an app
  // that a person uses. The last key has the System Settings show it under the name of the app.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${APP_ID}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escaped(program)}</string>
    <string>${HIDDEN}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>AssociatedBundleIdentifiers</key>
  <string>${APP_ID}</string>
</dict>
</plist>
`;
}

/** True while the switch is on. The file is the switch, so it can also be removed by hand. */
export const startsAtLogin = (file = agentFile()): boolean => fs.existsSync(file);

/** Turns the start at login on or off, for the program of GritShip as it is now. */
export function turn(on: boolean, program = process.execPath, file = agentFile()): void {
  if (!on) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written whole or not at all: macOS may read it in the same moment.
  const draft = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(draft, agentFor(program));
    fs.renameSync(draft, file);
  } finally {
    // Gone already when the file got its name.
    fs.rmSync(draft, { force: true });
  }
}

/** Writes the file again when it is there and the app has moved since. */
export function correct(program = process.execPath, file = agentFile()): void {
  if (!startsAtLogin(file)) return;
  if (fs.readFileSync(file, 'utf8') !== agentFor(program)) turn(true, program, file);
}

/**
 * False when the program is on a disk that can only be read: the .dmg of the app, or the place
 * where macOS runs a downloaded app that nobody has moved out of its folder. Neither place is
 * there at the next login.
 */
export function lasts(program = process.execPath): boolean {
  try {
    fs.accessSync(program, fs.constants.W_OK);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'EROFS';
  }
}
