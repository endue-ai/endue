// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// A new note (desk.apple-notes.add): its title as the first line, then the body, in the folder
// named or Notes' default one. It changes nothing else.

function main(params) {
  const app = notesApp();
  const title = String(params.title ?? "").trim();
  if (!title) throw coded("invalid", "title is the note's first line");
  const folder = params.folder
    ? folderNamed(app, params.folder)
    : maybe(() => app.defaultAccount().defaultFolder(), null);
  if (!folder) throw coded("not-found", "Notes has no default folder; name one");
  const lines = String(params.body ?? "").split(/\r?\n/);
  const body = [`<div><h1>${escaped(title)}</h1></div>`]
    .concat(lines.map((line) => (line ? `<div>${escaped(line)}</div>` : "<div><br></div>")))
    .join("");
  const note = app.Note({ body });
  folder.notes.push(note);
  const id = maybe(() => note.id(), null);
  return {
    added: true,
    id,
    name: title,
    folder: maybe(() => folder.name(), null),
    source: id ? `notes:${id}` : null,
  };
}

function escaped(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
