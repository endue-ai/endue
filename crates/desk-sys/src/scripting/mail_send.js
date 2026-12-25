// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// A message sent from Mail (desk.apple-mail.send, ADR 0950): to, cc, subject, body and files, from
// the person's default account, with no window opened. The desk runs it only after the person said
// to send it. Mail answers whether it took the message to send.

function main(params) {
  const app = mail();
  const message = written(params);
  const outgoing = compose(app, message, params.body, false);
  if (outgoing.send() === false) throw coded("failed", "Mail did not take the message to send");
  return {
    sent: true,
    to: message.to,
    cc: message.cc,
    subject: message.subject,
    attachments: namesOf(message.files),
  };
}
