// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// A new message in Mail for the person to send (desk.apple-mail.draft): to, cc, subject, body and
// files, opened in its own window. It is never sent here: only the person sends it.

function main(params) {
  const app = mail();
  const message = written(params);
  compose(app, message, params.body, true);
  return {
    opened: true,
    sent: false,
    to: message.to,
    cc: message.cc,
    subject: message.subject,
    ...(message.files.length > 0 ? { attachments: namesOf(message.files) } : {}),
  };
}
