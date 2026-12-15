// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// One of Mail's messages (desk.apple-mail.read), by the id find answered: sender, recipients,
// date, subject, its plain text up to 20 000 characters and its attachments' names. Reads only:
// the message is not opened, and an unread one stays unread.

const MOST_TEXT = 20000;

function main(params) {
  const app = mail();
  const id = Number(params.id);
  if (!Number.isInteger(id))
    throw coded("invalid", "id is a message's id from desk.apple-mail.find");
  const box = mailbox(app, params.mailbox, params.account);
  const message = box.messages.byId(id);
  const none = {};
  const subject = maybe(() => message.subject(), none);
  if (subject === none) {
    throw coded(
      "not-found",
      `Mail has no message ${id} there; find it again with desk.apple-mail.find`,
    );
  }
  const text = clip(
    maybe(() => message.content(), ""),
    MOST_TEXT,
  );
  const where = whereabouts(box, params);
  return {
    id,
    subject: subject || "",
    from: maybe(() => message.sender(), "") || "",
    to: people(message.toRecipients),
    cc: people(message.ccRecipients),
    date: iso(maybe(() => message.dateReceived(), null)),
    unread: maybe(() => message.readStatus(), true) === false,
    text: text.text,
    cut: text.cut,
    attachments: maybe(() => message.mailAttachments.name(), []),
    mailbox: where.mailbox,
    account: where.account,
    source: `mail:${id}`,
  };
}

/** Each recipient as `Name <address>`, or the address alone. */
function people(recipients) {
  const addresses = maybe(() => recipients.address(), []);
  const names = maybe(() => recipients.name(), []);
  return addresses.map((address, i) => (names[i] ? `${names[i]} <${address}>` : address));
}
