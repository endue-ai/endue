// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
// What Mail's scripts share: Mail while it runs, and a mailbox by its name.

/** Mail, only while it runs: a read never opens it. */
function mail() {
  return running("com.apple.mail", "Mail");
}

/** The mailbox `name`, in `account` when given; the inbox of every account when `name` is absent. */
function mailbox(app, name, account) {
  if (!name && !account) return app.inbox;
  const names = name ? [String(name)] : ["INBOX", "Inbox"];
  const places = account ? [app.accounts.byName(String(account))] : [app, ...app.accounts()];
  for (const place of places) {
    for (const each of names) {
      const box = place.mailboxes.byName(each);
      if (maybe(() => box.name(), null) !== null) return box;
    }
  }
  const where = account ? ` in ${account}` : "";
  throw coded("not-found", `Mail has no mailbox ${name || "Inbox"}${where}`);
}

/** Where `box` is, as find answers it and read takes it: its name and account, none for the inbox. */
function whereabouts(box, params) {
  if (!params.mailbox && !params.account) return { mailbox: null, account: null };
  return {
    mailbox: maybe(() => box.name(), null),
    account: maybe(() => box.account().name(), null),
  };
}

/** Each recipient as `Name <address>`, or the address alone. */
function people(recipients) {
  const addresses = maybe(() => recipients.address(), []);
  const names = maybe(() => recipients.name(), []);
  return addresses.map((address, i) => (names[i] ? `${names[i]} <${address}>` : address));
}
