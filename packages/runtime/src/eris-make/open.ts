import type { Commands } from "../commands";

/** How many times opening a just-saved app is tried, and how long apart, while the desk mounts it. */
const TRIES = 4;
const APART_MS = 250;

/** Open the app's window; the desk mounts a new app on app.changed, which may not be in yet. */
export async function openApp(commands: Pick<Commands, "run">, id: string): Promise<boolean> {
  for (let n = 0; n < TRIES; n += 1) {
    try {
      await commands.run("desk.apps.open", { app: id });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, APART_MS));
    }
  }
  return false;
}
