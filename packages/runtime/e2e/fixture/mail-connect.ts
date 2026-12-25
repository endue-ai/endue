// Test page part: with `?connect=mac` the mail page's desk lists the Mac's Mail (the built-in
// desk.apple-mail, ADR 0818) and one other mail connector, none connected, and its index holds no
// message; connecting the Mac's Mail answers as the core does once its first sync wrote the inbox.
// Never shipped.
import type { StubHandlers } from "@endue-ai/bridge";

const MAC = "desk.apple-mail";
const SOURCE = { connector: MAC, instance: "default" };

/** The inbox the first sync brings, newest first, received `minutes` before the page's clock. */
const INBOX: Array<[string, string, string, number, boolean]> = [
  ["Mina Park", "mina@example.com", "Contract draft for Monday", 12, true],
  ["Ledger", "billing@ledger.example", "Your December invoice", 95, true],
  ["Jun", "jun@example.com", "Photos from the trip", 400, false],
  ["Calendar", "calendar@example.com", "Invitation: design review", 1500, false],
];

const items = (now: number) =>
  INBOX.map(([name, email, title, minutes, unread], n) => {
    const at = new Date(now - minutes * 60_000).toISOString();
    return {
      kind: "message",
      id: `mac-${n + 1}`,
      source: SOURCE,
      title,
      updatedAt: at,
      receivedAt: at,
      from: { name, email },
      unread,
      snippet: `${title}: the first line of the text.`,
      raw: { mailbox: "inbox", flagged: false },
    };
  });

/** The handlers `?connect=mac` adds over the stub's: the ways to connect, and the inbox after. */
export function macMailHandlers(now: () => number): StubHandlers {
  let connected = false;
  const listed = () => [
    {
      id: MAC,
      title: "Mail on this Mac",
      resources: [{ kind: "message" }],
      instances: connected ? [{ id: "default", state: "connected" }] : [],
    },
    {
      id: "acme.fastmail",
      title: "Fastmail",
      resources: [{ kind: "message", actions: ["acme.fastmail.mail.send"] }],
      instances: [],
    },
  ];
  return {
    "connector.list": () => ({ connectors: listed() }),
    "connector.connect": () => {
      connected = true;
      return { instance: { id: "default", state: "connected" } };
    },
    "catalog.get": () => ({
      connectors: connected
        ? [{ id: MAC, kinds: [{ kind: "message" }], instances: ["default"] }]
        : [],
    }),
    "data.query": () => ({ items: connected ? items(now()) : [] }),
  } as unknown as StubHandlers;
}
