/**
 * Which of her tools open a window for the person to look at (ADR 0800): the desk's own open and
 * focus tools and an app's `<id>.open`. A window that appears while one runs is the person's, where
 * it opens today; a window that appears because another tool needed its app is her work's.
 */
const SHOWS = new Set([
  "desk.apps.open",
  "desk.windows.focus",
  "desk.windows.open-agents",
  "desk.views.open",
  "desk.agents.open",
]);

export const showsThePerson = (command: string): boolean =>
  SHOWS.has(command) || command.endsWith(".open");
