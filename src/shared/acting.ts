/** What an AI tool does at this moment, as its own output says it. */
export interface Action {
  /**
   * `searches`: it looks through the files of its folder. `opens`: it fetches a page of a
   * website. `asks`: it searches the web.
   */
  does: 'reads' | 'edits' | 'writes' | 'searches' | 'opens' | 'asks';
  /**
   * What it does that to: a file, by its path from the folder of the job, or a website, by its
   * host. Null for a search, which names no one thing.
   */
  on: string | null;
}

/** The agents whose work is shown. `own` is the agent of the owner that runs. */
export type Who = 'helm' | 'radar' | 'beacon' | 'forge' | 'signal' | 'own';

/**
 * What each agent of a project does at this moment. An agent that is not in it works on
 * nothing, or its tool has not said yet what it does.
 */
export type Acting = Partial<Record<Who, Action>>;
