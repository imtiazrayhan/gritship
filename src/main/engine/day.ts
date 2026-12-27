/** The day of a moment by the clock of this Mac, such as 2026-12-26. An ISO date has the one of Greenwich. */
export const dayOf = (date: Date): string =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
