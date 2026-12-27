/** App-wide preferences stored locally on this Mac. */
export interface Prefs {
  /** Whether GritShip posts notifications of macOS. */
  notifications: boolean;
  /** Absent on earlier installations and until this Mac opts in. */
  codex?: boolean;
}
