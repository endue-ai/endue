// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// Mail's inbox for the built-in connector desk.apple-mail (ADR 0818): the newest messages in the
// inbox of every account, received in the last `days` days, at most `limit`, each with its flag
// and Message-ID; the newest `bodies` of them with their recipients, account and plain text too.
// Reads only: no message is opened, and an unread one stays unread.

const MOST_TEXT = 8000;

function main(params) {
  const app = mail();
  const box = app.inbox;
  const most = count(params.limit, 60, 200);
  const bodies = Math.min(count(params.bodies, 25, 60), most);
  const days = count(params.days, 30, 365);
  const since = new Date(Date.now() - days * 86400000);
  const found = box.messages.whose({ dateReceived: { _greaterThan: since } });
  const dates = found.dateReceived();
  const ids = found.id();
  const subjects = found.subject();
  const senders = found.sender();
  const read = found.readStatus();
  const flags = maybe(() => found.flaggedStatus(), []);
  const headers = maybe(() => found.messageId(), []);
  const messages = newestFirst(dates)
    .slice(0, most)
    .map((i, n) => {
      const message = {
        id: ids[i],
        subject: subjects[i] || "",
        from: senders[i] || "",
        date: iso(dates[i]),
        unread: read[i] === false,
        flagged: flags[i] === true,
        messageId: headers[i] || null,
      };
      return n < bodies ? { ...message, ...whole(box.messages.byId(ids[i])) } : message;
    });
  return { messages, more: dates.length - messages.length };
}

/** What a message holds besides its list row: recipients, its account and its text. */
function whole(message) {
  const text = clip(
    maybe(() => message.content(), ""),
    MOST_TEXT,
  );
  return {
    to: people(message.toRecipients),
    cc: people(message.ccRecipients),
    account: maybe(() => message.mailbox().account().name(), null),
    text: text.text,
    cut: text.cut,
  };
}
