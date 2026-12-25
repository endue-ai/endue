/**
 * An app the desk does not hold (ADR 0828). "Not installed" means `app.list` has no entry with
 * the id; an app that is there but failed, turned off or without a window keeps its own words.
 * This is the one place that says so when the app is asked to open, and the place a later change
 * offers to get the app. The words name the id: Eris, agents and scripts read them, and the
 * runtime does not know the name of an app it does not hold.
 */
import { CommandError } from "./commands";

/** What `desk.apps.open` answers for an id the desk does not hold. */
export function notInstalled(id: string): CommandError {
  return new CommandError("failed", `${id} is not installed`);
}
