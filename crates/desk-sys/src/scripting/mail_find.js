// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// Mail's messages (desk.apple-mail.find): the newest in one mailbox, or in the inbox of every
// account when none is named, by text in the subject or sender, by sender, unread only, received
// since a date. Reads only: no message is opened or marked read.

function main(params) {
  const app = mail();
  const box = mailbox(app, params.mailbox, params.account);
  const most = count(params.limit, 20, 50);
  const found = matching(box.messages, params);
  const dates = found.dateReceived();
  const [ids, subjects, senders, read] = [
    found.id(),
    found.subject(),
    found.sender(),
    found.readStatus(),
  ];
  const where = whereabouts(box, params);
  const messages = newestFirst(dates)
    .slice(0, most)
    .map((i) => ({
      id: ids[i],
      subject: subjects[i] || "",
      from: senders[i] || "",
      date: iso(dates[i]),
      unread: read[i] === false,
      mailbox: where.mailbox,
      account: where.account,
      source: `mail:${ids[i]}`,
    }));
  return { messages, more: dates.length - messages.length };
}

/** The messages that match every filter given. */
function matching(messages, params) {
  const all = [];
  if (params.text) {
    const text = String(params.text);
    all.push({ _or: [{ subject: { _contains: text } }, { sender: { _contains: text } }] });
  }
  if (params.sender) all.push({ sender: { _contains: String(params.sender) } });
  if (params.unread === true) all.push({ readStatus: false });
  if (params.since) all.push({ dateReceived: { _greaterThan: when(params.since, "since") } });
  if (all.length === 0) return messages;
  return messages.whose(all.length === 1 ? all[0] : { _and: all });
}
