// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// What Notes' scripts share: Notes while it runs, a folder by its name, and a note's text.

/** Notes, only while it runs: a read never opens it. */
function notesApp() {
  return running("com.apple.Notes", "Notes");
}

/** The folder `name`. */
function folderNamed(app, name) {
  const folder = app.folders.byName(String(name));
  if (maybe(() => folder.name(), null) === null)
    throw coded("not-found", `Notes has no folder ${name}`);
  return folder;
}

/** The text of a note: Notes' own plain text, else its HTML body without tags. */
function noteText(note) {
  const plain = maybe(() => note.plaintext(), null);
  return plain !== null ? String(plain) : textOf(maybe(() => note.body(), ""));
}

/** The text of `html`: a line for each block or break, tags gone, entities read. */
function textOf(html) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return (
    String(html || "")
      // A line ends at its block's end, however many blocks end there; a break before it is the same end.
      .replace(/(<br\s*\/?>)?(\s*<\/(div|p|li|h[1-6]|tr)>)+/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
        if (name[0] !== "#") return named[name.toLowerCase()] ?? whole;
        const code =
          name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** The name of the folder `note` is in. */
function folderOf(note) {
  return maybe(() => note.container().name(), null);
}
