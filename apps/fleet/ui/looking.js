// Whether the person is looking at a run (ADR 0543), so no notice tells them what they see: its
// card on Fleet's own page while that has the keys; else, by the desk's window list, the run's
// local agent screen in the window in focus, or that window being the terminal's with the tab in
// the run's folder on screen. The terminal is asked only while its window is in focus, so the
// question never opens it. An app cannot see whether the desk itself has the keys: as the
// terminal's own notices do (ADR 0113), the window in focus counts as looked at.

const TERMINAL = "endue.terminal";
/** The view of a local agent's screen, `local:claude` (ADR 0110). */
const LOCAL_VIEW = "local:";

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {{ view: string, app?: string, focused?: boolean }} Pane
 * @typedef {{ focused?: boolean, hidden?: boolean, panes?: Pane[] }} Window
 * @typedef {{ run(id: string, args?: Record<string, unknown>): Promise<unknown> }} Commands
 */

/**
 * @param {Commands} commands
 * @param {(id: string) => boolean} onPage whether the run's card is in view on Fleet's page
 * @returns {(run: Entry) => Promise<boolean>}
 */
export function createLooking(commands, onPage) {
  return async (run) => {
    if (onPage(String(run.id))) return true;
    const desk = /** @type {{ windows?: Window[] } | null} */ (
      await commands.run("desk.windows.list").catch(() => null)
    );
    const window = desk?.windows?.find((w) => w.focused === true && w.hidden !== true);
    if (!window) return false;
    const panes = window.panes ?? [];
    const focused = panes.filter((pane) => pane.focused === true);
    const shown = focused.length > 0 ? focused : panes;
    if (typeof run.agent === "string" && shown.some((p) => p.view === `${LOCAL_VIEW}${run.agent}`))
      return true;
    if (typeof run.cwd !== "string" || !shown.some((pane) => pane.app === TERMINAL)) return false;
    const sessions = await commands.run("endue.terminal.sessions").catch(() => null);
    return (
      Array.isArray(sessions) &&
      sessions.some((session) => session?.shown === true && session.cwd === run.cwd)
    );
  };
}
