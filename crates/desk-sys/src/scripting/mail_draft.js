// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// A new message in Mail for the person to send (desk.apple-mail.draft): to, cc, subject and body,
// opened in its own window. It is never sent here: only the person sends it.

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+$/;

function main(params) {
  const app = mail();
  const to = addresses(params.to, "to");
  const cc = addresses(params.cc, "cc");
  if (to.length === 0) throw coded("invalid", "to names at least one address");
  const subject = String(params.subject ?? "");
  const message = app.OutgoingMessage({
    subject,
    content: String(params.body ?? ""),
    visible: true,
  });
  app.outgoingMessages.push(message);
  for (const address of to) message.toRecipients.push(app.Recipient({ address }));
  for (const address of cc) message.ccRecipients.push(app.Recipient({ address }));
  return { opened: true, sent: false, to, cc, subject };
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
