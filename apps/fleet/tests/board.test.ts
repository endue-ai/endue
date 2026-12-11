// desk.fleet is a UI app whose board is a universal view written as data (view.json, ADR 0542), so a
// person can open it in the view builder and keep their own copy. The manifest and the view pass
// their schemas, and the board as it was written before Needs you still validates and draws.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { entriesFromItems } from "../../../packages/app-sdk/src/index";
import type { Item, UniversalView } from "../../../packages/bridge/src/index";
import { kanbanOf, rowsOf } from "../../../packages/ui/src/universal/index";
import { manifest, RUNS, view } from "./fixtures";

const root = join(import.meta.dirname, "../../..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function validator(id: string) {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0", "agent/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema(id);
  if (!validate) throw new Error(`cannot compile ${id}`);
  return validate;
}

const VIEW = "https://endue.ai/specs/view/v0/universal.schema.json#/$defs/UniversalView";
const before = () =>
  (
    readJson(join(root, "specs/view/v0/vectors/valid/universal-fleet-before.json")) as {
      instance: UniversalView;
    }
  ).instance;

describe("desk.fleet", () => {
  it("is a valid plugin whose board is a valid universal view", () => {
    const app = validator("https://endue.ai/specs/app/v0/app.schema.json");
    expect(app(manifest()), JSON.stringify(app.errors)).toBe(true);
    expect(manifest()).toMatchObject({ id: "desk.fleet", kind: "ui", entry: "ui/index.html" });
    const valid = validator(VIEW);
    expect(valid(view()), JSON.stringify(valid.errors)).toBe(true);
    expect(view().types).toEqual(["attention", "kanban", "list", "timeline"]);
    expect(view().source).toEqual({
      items: { kinds: ["run"], sort: [{ field: "startedAt", dir: "desc" }], limit: 500 },
    });

    // The board as it was: still a valid view, and still five columns of the same runs.
    const old = before();
    expect(valid(old), JSON.stringify(valid.errors)).toBe(true);
    for (const board of [old, view()]) {
      const columns = kanbanOf(
        rowsOf({ entries: entriesFromItems(RUNS as Item[]) }, board.map ? { map: board.map } : {}),
        board.options?.groups ?? [],
      );
      expect(columns.map((column) => [column.group, column.rows.length])).toEqual([
        ["waiting", 3],
        ["running", 3],
        ["done", 2],
        ["failed", 3],
        ["cancelled", 1],
      ]);
    }
  });

  it("acts only through commands it contributes or Permissions answers for the person", () => {
    const commands = new Set((manifest().contributes?.commands ?? []).map((command) => command.id));
    for (const action of view().actions ?? []) expect(commands).toContain(action.command);
    for (const key of view().keys ?? []) expect(commands).toContain(key.command);
    const invoke = manifest().permissions?.find((one) => one.permission === "cmd:invoke") as
      | { ids: string[] }
      | undefined;
    expect(invoke?.ids).not.toContain("endue.permissions.approve");
  });
});
