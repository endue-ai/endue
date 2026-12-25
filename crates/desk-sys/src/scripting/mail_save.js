// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// The files one of Mail's messages carries, saved to the folder the desk made for them in Downloads
// (desk.apple-mail.save-files, ADR 0950): the one named, or all of them. The message is not opened.

/** The most files one call saves. */
const MOST_FILES = 20;

function main(params) {
  const app = mail();
  const id = Number(params.id);
  if (!Number.isInteger(id))
    throw coded("invalid", "id is a message's id from desk.apple-mail.find");
  const box = mailbox(app, params.mailbox, params.account);
  const message = box.messages.byId(id);
  const names = maybe(() => message.mailAttachments.name(), null);
  if (names === null) throw coded("not-found", `Mail has no message ${id} there`);
  const wanted = params.name ? names.filter((name) => name === params.name) : names;
  if (wanted.length === 0) {
    const has = names.length > 0 ? `it carries ${names.join(", ")}` : "it carries no files";
    throw coded("not-found", `the message has no file ${params.name ?? ""}: ${has}`);
  }
  const files = [];
  for (const name of new Set(wanted.slice(0, MOST_FILES))) {
    const path = `${params.folder}/${plainName(name)}`;
    app.save(message.mailAttachments.byName(name), { in: Path(path) });
    files.push(path);
  }
  return { saved: files.length, files, source: `mail:${id}` };
}

/** A file's name that stays in its folder, whatever the message calls it. */
const plainName = (name) =>
  String(name)
    .replace(/[/:\0]/g, "-")
    .replace(/^\.+/, "") || "file";
