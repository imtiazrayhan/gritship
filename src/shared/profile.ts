// What the app's main process and its page tell each other about the reading of a project.
// Types only: the page gets no code from here.
import type { ProductBrief, ProjectType } from './product';
import type { EngineName } from './ai';

/** The agents that come with the app. */
export type AgentId = 'board' | 'coder' | 'growth' | 'outreach';

/** One agent, and whether it fits the project. */
export interface Suggestion {
  id: AgentId;
  name: string;
  /** What the agent does. */
  does: string;
  fits: boolean;
  /** The reason, in the words of the AI that read the project. */
  why: string;
}

/** What an AI understood of a project. */
export interface Profile {
  classification?: { type: ProjectType; reason: string };
  typeOverride?: ProjectType;
  /** Only the owner can enable public source research on a publishing repository. */
  research?: string;
  /** What the product is. The user can correct it. */
  about: string;
  /** Who it is for. The user can correct it. */
  audience: string;
  /** Only fields saved by the owner. A scan cannot overwrite these. */
  brief?: ProductBrief;
  /** What the project itself supports. Older readings omit this. */
  intelligence?: {
    suggestions?: ProductBrief;
    value: string;
    market: string;
    advantage: string;
    alternatives: string;
    stage: 'development' | 'launch' | 'growth' | 'maturity' | 'unknown';
    evidence: string;
  };
  /** What it is built with. Empty when that did not show. */
  stack: string[];
  /** Every agent of the app, in the order shown. */
  agents: Suggestion[];
  /** When the project was read, as an ISO date. */
  read: string;
  /** The tool that read it. */
  by: EngineName;
  /** True when the user changed the words after the reading. */
  corrected: boolean;
}

/** What is known of a project now. */
export interface Known {
  /** Null when the project was not read yet. */
  profile: Profile | null;
  /** True while an AI reads the project, and while its first reading waits for its turn. */
  reading: boolean;
  /**
   * True for a project that was added and did not start yet: once it is read, its agents start by
   * themselves. Not there for any other project.
   */
  starts?: true;
  /** Why the last reading failed, while the project has no profile and since the app was opened. */
  failed?: { why: Unread; detail: string | null };
}

/** Why a project was not read, or why the user's words were not saved. */
export type Unread =
  /** No project has this name. */
  | 'unknown'
  /** No AI tool is ready. */
  | 'ai'
  /** The project is a website, which only Claude Code can read, and Claude Code is not ready. */
  | 'web'
  /** The newest state of the repo could not be fetched. `detail` holds what git said. */
  | 'fetch'
  /** No model did the job now. `detail` holds what the tools said. */
  | 'later'
  /** The user's description is empty. */
  | 'empty'
  /** Anything else. `detail` holds the reason. */
  | 'failed';

export type Read =
  { ok: true; profile: Profile } | { ok: false; why: Unread; detail: string | null };

export type ProfileEdit = Pick<Profile, 'about' | 'audience' | 'brief'> & {
  typeOverride?: ProjectType | 'auto';
  research?: string;
};
