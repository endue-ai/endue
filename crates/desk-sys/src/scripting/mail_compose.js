// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// What the scripts that write a message share (desk.apple-mail.draft and desk.apple-mail.send): the
// addresses and the files they name, checked before anything is made in Mail, and the message made
// of them.

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+$/;

/** How long Mail gets to take each file in, in seconds, before the message is used. */
const TAKE_IN = 0.4;

/** What `params` ask to write, checked: at least one address to send to, and whole paths. */
function written(params) {
  const to = addresses(params.to, "to");
  const cc = addresses(params.cc, "cc");
  if (to.length === 0) throw coded("invalid", "to names at least one address");
  return { to, cc, subject: String(params.subject ?? ""), files: files(params.attachments) };
}

/** A new message in Mail as `message` (`written`) says, with `body`, its window open or not. */
function compose(app, { to, cc, subject, files: attached }, body, visible) {
  const message = app.OutgoingMessage({ subject, content: String(body ?? ""), visible });
  app.outgoingMessages.push(message);
  for (const address of to) message.toRecipients.push(app.Recipient({ address }));
  for (const address of cc) message.ccRecipients.push(app.Recipient({ address }));
  for (const file of attached) {
    message.attachments.push(app.Attachment({ fileName: Path(file) }));
    delay(TAKE_IN);
  }
  return message;
}

/** The addresses in `list`; one that is not an address is refused. */
function addresses(list, name) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw coded("invalid", `${name} is a list of addresses`);
  return list.map((each) => {
    const address = String(each).trim();
    if (!ADDRESS.test(address)) throw coded("invalid", `${name}: ${each} is not an email address`);
    return address;
  });
}

/** The whole paths in `list`; anything else is refused. */
function files(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw coded("invalid", "attachments is a list of files");
  return list.map((each) => {
    const file = String(each);
    if (!file.startsWith("/")) throw coded("invalid", `attachments: ${file} is not a whole path`);
    return file;
  });
}

/** Each file's own name, as the answer says what went along. */
const namesOf = (paths) => paths.map((path) => path.split("/").pop());
