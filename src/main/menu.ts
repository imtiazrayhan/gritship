import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron';

export interface ProjectSummary {
  name: string;
  waiting: number;
  working: boolean;
}

/** What the menu of the icon in the menu bar shows. */
export interface Shown {
  /** For how many projects Helm is on. */
  helm: number;
  /** Whether macOS starts GritShip at login. Null where the app cannot offer that. */
  login: boolean | null;
  /** Total items waiting for user action across all projects. */
  waiting?: number;
  /** Short description of a currently active job, if any. */
  working?: string | null;
  /** Per-project summaries for quick jumping from the menu bar. */
  projects?: readonly ProjectSummary[];
  notifications?: boolean;
  /** Whether agy gets no jobs until its installed version is tested, though it had some before. */
  untried?: boolean;
}

/** What a click in the menu does. */
export interface Does {
  show: () => void;
  update?: MenuItemConstructorOptions;
  login: (on: boolean) => void;
  quit: () => void;
  openProject?: (name: string) => void;
  pauseAll?: () => void;
  notifications?: (on: boolean) => void;
  tools?: () => void;
}

/** The menu of the icon in the menu bar. With no window open, it is the only way to GritShip. */
export function menuItems(
  { helm, login, waiting, working, projects, notifications, untried }: Shown,
  does: Does,
): MenuItemConstructorOptions[] {
  const count = helm === 0 ? 'no project' : helm === 1 ? 'one project' : `${helm} projects`;
  const projectItems: MenuItemConstructorOptions[] =
    projects && projects.length > 0 && does.openProject
      ? [
          { type: 'separator' },
          ...projects.map((p) => {
            const tags: string[] = [];
            if (p.waiting > 0) tags.push(`${p.waiting} waiting`);
            if (p.working) tags.push('working');
            const suffix = tags.length > 0 ? ` (${tags.join(', ')})` : '';
            return {
              label: `${p.name}${suffix}`,
              click: () => does.openProject?.(p.name),
            };
          }),
        ]
      : [];

  return [
    { label: 'Open GritShip', click: () => does.show() },
    { label: `Helm is on for ${count}`, enabled: false },
    ...(working ? [{ label: `Active: ${working}`, enabled: false }] : []),
    ...(waiting && waiting > 0
      ? [
          {
            label: `${waiting === 1 ? '1 item waiting for you' : `${waiting} items waiting for you`}`,
            enabled: false,
          },
        ]
      : []),
    ...(untried && does.tools
      ? [{ label: 'agy waits for its limits test', click: () => does.tools?.() }]
      : []),
    ...projectItems,
    { type: 'separator' },
    ...(does.update ? [does.update] : []),
    ...(helm > 0 && does.pauseAll
      ? [{ label: 'Pause all autopilot', click: () => does.pauseAll?.() }]
      : []),
    ...(notifications !== undefined && does.notifications
      ? [
          {
            label: 'Desktop notifications',
            type: 'checkbox' as const,
            checked: notifications,
            click: () => does.notifications?.(!notifications),
          },
        ]
      : []),
    ...(login === null
      ? []
      : [
          {
            label: 'Start GritShip when I log in',
            type: 'checkbox' as const,
            checked: login,
            click: () => does.login(!login),
          },
        ]),
    { label: 'Quit GritShip', click: () => does.quit() },
  ];
}

/**
 * The menu at the top of the screen. The one that Electron makes by itself has "Reload" on Cmd+R,
 * a key that a user of a browser presses out of habit, and the page then forgets what was typed.
 * It also has the tools for developers. Both are there only while `npm run dev` runs.
 */
export function appMenu(
  dev: boolean,
  does: Pick<Does, 'quit' | 'update'>,
): MenuItemConstructorOptions[] {
  return [
    {
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        ...(does.update ? [does.update] : []),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        // Not the item of macOS, which quits without the question.
        { label: 'Quit GritShip', accelerator: 'Command+Q', click: () => does.quit() },
      ],
    },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...(dev
          ? ([
              { role: 'reload' },
              { role: 'forceReload' },
              { role: 'toggleDevTools' },
              { type: 'separator' },
            ] satisfies MenuItemConstructorOptions[])
          : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
}

/** What the menu for text needs to know of the place that was clicked. */
export type Clicked = Pick<
  ContextMenuParams,
  'isEditable' | 'selectionText' | 'misspelledWord' | 'dictionarySuggestions'
> & { editFlags: Pick<ContextMenuParams['editFlags'], 'canCut' | 'canCopy' | 'canPaste'> };

/**
 * The menu of a click with the right button: on a word that macOS takes for misspelled, what it
 * could be, and then what every app on a Mac has for text. Null where there is no text to do
 * something with.
 */
export function textMenu(
  { isEditable, selectionText, misspelledWord, dictionarySuggestions, editFlags }: Clicked,
  does: { correct: (word: string) => void; learn: (word: string) => void },
): MenuItemConstructorOptions[] | null {
  if (!isEditable) return selectionText.trim() ? [{ role: 'copy' }] : null;
  const words: MenuItemConstructorOptions[] = misspelledWord
    ? [
        ...(dictionarySuggestions.length
          ? dictionarySuggestions.map((word) => ({ label: word, click: () => does.correct(word) }))
          : [{ label: 'No guesses found', enabled: false }]),
        { type: 'separator' },
        { label: 'Learn spelling', click: () => does.learn(misspelledWord) },
        { type: 'separator' },
      ]
    : [];
  return [
    ...words,
    { role: 'cut', enabled: editFlags.canCut },
    { role: 'copy', enabled: editFlags.canCopy },
    { role: 'paste', enabled: editFlags.canPaste },
    { role: 'selectAll' },
  ];
}
