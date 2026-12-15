// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// One note (desk.apple-notes.read), by the id find answered: its title, folder, text up to
// 20 000 characters, and when it was made and changed. Reads only.

const MOST_TEXT = 20000;

function main(params) {
  const app = notesApp();
  if (!params.id) throw coded("invalid", "id is a note's id from desk.apple-notes.find");
  const id = String(params.id);
  const note = app.notes.byId(id);
  const none = {};
  const name = maybe(() => note.name(), none);
  if (name === none)
    throw coded("not-found", `Notes has no note ${id}; find it again with desk.apple-notes.find`);
  const text = clip(noteText(note), MOST_TEXT);
  return {
    id,
    name: name || "",
    folder: folderOf(note),
    text: text.text,
    cut: text.cut,
    created: iso(maybe(() => note.creationDate(), null)),
    modified: iso(maybe(() => note.modificationDate(), null)),
    source: `notes:${id}`,
  };
}
