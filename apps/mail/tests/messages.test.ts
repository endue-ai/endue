// The catalogs and the code agree: every id the code reads is there in every language, none is spare.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(join(app, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : /\.(js|html)$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );
const source = [
  ...files("ui").map((name) => readFileSync(join(app, name), "utf8")),
  readFileSync(join(app, "app.json"), "utf8"),
].join("\n");
const catalog = (language: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));
const en = catalog("en");

/** Ids the code builds from a word: each family and the words it takes. */
const FAMILIES: Record<string, string[]> = {
  "mailbox.": ["inbox", "unread", "flagged", "sent", "drafts", "archive", "trash", "junk"],
  "state.": ["accepted", "declined", "tentative", "delegated", "needsAction"],
  "invite.": ["cancelled", "reply", "publish", "request"],
  "invite.you.": ["accepted", "declined", "tentative"],
  "invite.answer.": ["accepted", "tentative", "declined"],
  "rsvp.subject.": ["accepted", "tentative", "declined"],
  "rsvp.body.": ["accepted", "tentative", "declined"],
  "status.answered.": ["accepted", "tentative", "declined"],
  "status.moved.": ["inbox", "archive", "trash", "junk"],
  "reader.no.": ["send", "move", "flag"],
  "error.readDenied.": ["messages", "message", "changes"],
  "error.readFailed.": ["messages", "message", "changes"],
  "error.cannot.": ["send", "move", "flag"],
  "error.failed.": ["send", "move", "flag"],
};

it("every id the code reads is in every catalog, and every id of the catalog is read", () => {
  const read = [
    ...[...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/\btool\(\s*"([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/data-(?:t|label|tip|example)="([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/"titleMessage": "([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/new Failure\(\s*"([^"]+)"/g)].map((m) => `error.${m[1]}`),
    ...Object.entries(FAMILIES).flatMap(([prefix, words]) => words.map((w) => `${prefix}${w}`)),
  ];
  expect(read.length).toBeGreaterThan(60);
  for (const language of LANGUAGES)
    for (const id of read) expect(catalog(language), `${language} ${id}`).toHaveProperty([id]);
  const quoted = new Set([...source.matchAll(/"([a-zA-Z0-9.]+)"/g)].map((m) => m[1] ?? ""));
  const spare = Object.keys(en).filter(
    (id) =>
      !read.includes(id) &&
      !quoted.has(id) &&
      !(id.startsWith("command.") && source.includes(`"endue.mail.${id.slice(8)}"`)) &&
      !(id === "command.sendMessage" && source.includes('"endue.mail.send-message"')) &&
      !(id === "command.editDraft" && source.includes('"endue.mail.edit-draft"')) &&
      !(id === "command.toggleUnread" && source.includes('"endue.mail.toggle-unread"')),
  );
  expect(spare).toEqual([]);
});
