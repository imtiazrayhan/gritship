/** Something that is not in place on this Mac, and that the user can put in place. */
export interface Finding {
  text: string;
  /** What to run in Terminal for it. Empty when there is no command. */
  commands: string[];
}
