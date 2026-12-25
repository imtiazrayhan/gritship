// What the app's main process and its page tell each other about the services of a project. A
// service is a command-line tool that is signed in on this Mac. Types only: the page gets no
// code from here.

/** The services that the owner switched on for a project. Each is off until then. */
export interface Services {
  /** Before a run, GritShip has gh read the repo of the project on GitHub. */
  github: boolean;
}
