import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type {
  AppManifest,
  Item,
  UniversalPage,
  UniversalView,
} from "../../../packages/bridge/src/index";
import { page } from "../../../packages/bridge/src/stub-query";
import { pageProblems } from "../../../packages/bridge/src/stub-universal";
import { sample } from "../../chat/tests/chat-fixtures";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = () => readJson(join(root, "apps/chat-digest/app.json")) as AppManifest;
const chat = () => readJson(join(root, "apps/chat/app.json")) as AppManifest;

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

const view = () => manifest().view as UniversalPage;
const sections = () => view().sections;
/** A section's items query, if it has one. */
const query = (s: UniversalView) => ("items" in s.source ? s.source.items : undefined);
/** A section's items from the chat fixtures (three services and one mail message). */
const answer = (s: UniversalView): Item[] => {
  const items = query(s);
  return items ? page(sample(), items).items : [];
};

describe("endue.chat-digest", () => {
  it("names its command in the desk's six languages, the English one as the manifest does", () => {
    const folder = join(root, "apps/chat-digest/messages");
    const [command] = manifest().contributes?.commands ?? [];
    expect(readdirSync(folder).sort()).toEqual(
      ["de", "en", "fr", "ja", "ko", "zh"].map((l) => `${l}.json`),
    );
    const words = (l: string) => readJson(join(folder, `${l}.json`)) as Record<string, string>;
    expect(words("en")["command.open"]).toBe(command?.title);
    for (const l of ["ko", "ja", "zh", "fr", "de"]) expect(words(l)["command.open"]).toBeTruthy();
  });

  it("is a data-only view app with one inline page and an alias that opens it", () => {
    const validate = manifestValidator();
    const app = manifest();
    expect(validate(app), JSON.stringify(validate.errors)).toBe(true);
    expect(app).toMatchObject({ id: "endue.chat-digest", kind: "view" });
    expect(app.entry).toBeUndefined();
    expect(pageProblems(view())).toEqual([]);
    // Three counts in a row over the three lists, as the item view's two grids had them.
    expect(view()).toMatchObject({ id: "endue.chat-digest", columns: 3 });
    expect(app.contributes?.commands).toEqual([
      expect.objectContaining({
        id: "endue.chat-digest.open",
        titleMessage: "command.open",
        runs: { command: "desk.views.open", args: { id: "endue.chat-digest" } },
      }),
    ]);
  });

  it("gives Eris its open command, which only opens the page, in both languages' words", () => {
    const [command] = manifest().contributes?.commands ?? [];
    expect(command).toMatchObject({ id: "endue.chat-digest.open", agent: true });
    expect(command?.description).toBeTruthy();
    expect(command?.irreversible).toBeUndefined();
    expect(command?.keywords).toEqual(expect.arrayContaining(["unread", "안 읽은", "채팅"]));
  });

  it("draws three counts and three lists, every one over chat messages only", () => {
    expect(sections().map((s) => `${s.type}:${s.title}`)).toEqual([
      "stat:Unread",
      "stat:Mentions",
      "stat:Direct",
      "list:Mentions",
      "list:Direct messages",
      "list:Latest across every chat",
    ]);
    for (const s of sections()) {
      expect(query(s)?.kinds, s.title).toEqual(["message"]);
      expect(query(s)?.where?.[0], s.title).toEqual({ field: "raw.channel", op: "exists" });
      // No sources named: one digest covers every chat account at once.
      expect(query(s)?.sources, s.title).toBeUndefined();
      expect(s.empty, s.title).toBeTruthy();
    }
  });

  it("each section answers the chat fixtures as the chat app counts them, mail left out", () => {
    const [unread, mentions, direct, mentionList, dmList, latest] = sections().map(answer);
    expect(unread?.map((i) => i.id).sort()).toEqual(["d-2", "s-3", "s-4", "s-6", "s-7"]);
    expect(mentions?.map((i) => i.id)).toEqual(["s-6"]);
    expect(direct?.map((i) => i.id)).toEqual(["s-7"]);
    expect(mentionList?.map((i) => i.id)).toEqual(["s-6"]);
    expect(dmList?.map((i) => i.id)).toEqual(["s-7"]);
    expect(latest?.map((i) => i.id)).toEqual([
      "d-2",
      "s-7",
      "s-6",
      "s-5",
      "s-4",
      "s-3",
      "s-2",
      "s-1",
      "d-1",
      "t-1",
    ]);
  });

  it("its actions are endue.chat's commands, with the item's source and id", () => {
    const commands = new Set((chat().contributes?.commands ?? []).map((c) => c.id));
    const actions = sections().flatMap((s) => s.actions ?? []);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(commands.has(action.command), action.command).toBe(true);
      expect(action.args).toEqual({
        source: { connector: "{source.connector}", instance: "{source.instance}" },
        id: "{id}",
      });
    }
  });
});
