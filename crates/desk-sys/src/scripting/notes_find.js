// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// Notes' notes (desk.apple-notes.find): the most recently changed, in one folder or all, by text
// in the title or the note, each with a short snippet. Reads only.

const SNIPPET = 200;

function main(params) {
  const app = notesApp();
  const most = count(params.limit, 20, 50);
  const all = params.folder ? folderNamed(app, params.folder).notes : app.notes;
  const found = params.text ? containing(all, String(params.text)) : all;
  const changed = found.modificationDate();
  const [ids, names] = [found.id(), found.name()];
  const notes = newestFirst(changed)
    .slice(0, most)
    .map((i) => {
      const note = app.notes.byId(ids[i]);
      const snippet = clip(noteText(note).replace(/\s+/g, " ").trim(), SNIPPET);
      return {
        id: ids[i],
        name: names[i] || "",
        folder: folderOf(note),
        modified: iso(changed[i]),
        snippet: snippet.text,
        source: `notes:${ids[i]}`,
      };
    });
  return { notes, more: changed.length - notes.length };
}

/** The notes with `text` in their title or text; by title alone where Notes cannot search text. */
function containing(all, text) {
  const byText = all.whose({
    _or: [{ name: { _contains: text } }, { plaintext: { _contains: text } }],
  });
  try {
    byText.id();
    return byText;
  } catch {
    return all.whose({ name: { _contains: text } });
  }
}
