// What the app's main process and its page tell each other about the services of a project. A
// service is a place outside the product where GritShip reads before a run. Types only: the page
// gets no code from here.

/** The services that the owner switched on for a project. Each is off until then. */
export interface Services {
  /** Before a run, GritShip has gh read the repo of the project on GitHub. */
  github: boolean;
  /**
   * Before a run of an agent of the owner that reads Gmail, GritShip reads the mails in the inbox
   * of the connected Gmail that name the product.
   */
  gmail: boolean;
}
