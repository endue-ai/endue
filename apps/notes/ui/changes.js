// What Notes tells the desk when an open note's file changes on disk (desk.files.changed, whose
// desk.files.on-change decides what happens). Notes' auto-save writes the file itself, and the watch
// on it fires for that write too: a file that holds what this frame wrote there, or is writing, is
// no news. Reported, the desk reloaded the note under the person's typing and, when they had typed
// on meanwhile, asked about it in the talk line, which took the keys they were typing with.

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {{ path: string, saved?: string, writing?: string }} Watched
 */

/** Whether `disk`, a note's file as it is now, is what this frame wrote or is writing there. */
export const ownWrite = (/** @type {Watched} */ note, /** @type {string | undefined} */ disk) =>
  disk !== undefined && (disk === note.saved || disk === note.writing);

/**
 * Hear `fs.changed` for the watches `noteOf` knows, and run desk.files.changed for each change that
 * is not the note's own.
 * @param {{ bridge: AppContext["bridge"], commands: AppContext["commands"], quietly(path: string): Promise<string | undefined> }} deps
 * @param {(watchId: string) => Watched | undefined} noteOf
 */
export function followChanges({ bridge, commands, quietly }, noteOf) {
  bridge.onEvent(async (/** @type {BridgeEvent} */ event) => {
    if (event.event !== "fs.changed") return;
    const note = noteOf(event.data.watchId);
    if (!note) return;
    if (ownWrite(note, await quietly(note.path))) return;
    commands.run("desk.files.changed", { path: note.path }).catch(() => {});
  });
}
