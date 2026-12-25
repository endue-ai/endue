import { readFileSync } from "node:fs";
import * as ui from "@endue-ai/ui";
import { expect, it } from "vitest";
import { EDIT_TOOL, KEEP_TOOL, MAKE_TOOL, READ_TOOL, REMOVE_TOOL, SKETCH_TOOL } from "./specs";

const schema = new URL("../../../../specs/bridge/v0/cmd.schema.json", import.meta.url);
const limit = JSON.parse(readFileSync(schema, "utf8")).$defs.CmdRegisterParams.properties
  .description.maxLength;

it.each(Object.entries({ MAKE_TOOL, SKETCH_TOOL, KEEP_TOOL, REMOVE_TOOL, READ_TOOL, EDIT_TOOL }))(
  "keeps %s within the command registration contract",
  (_, tool) => {
    expect([...tool.description].length).toBeLessThanOrEqual(limit);
  },
);

it("names only parts and functions the kit has, and all a brain needs to put them together", () => {
  const sheet = (name: string) =>
    readFileSync(new URL(`../../../ui/src/${name}`, import.meta.url), "utf8");
  const answer = ["answer.css", "answer-figures.css", "answer-controls.css"];
  const kit = ["components.css", "patterns.css", "data.css", "record.css", ...answer]
    .map(sheet)
    .join("\n");
  for (const tool of [MAKE_TOOL, SKETCH_TOOL]) {
    const said = JSON.stringify(tool.args);
    const names = [...said.matchAll(/\.(desk-[\w-]+)/g)].map((found) => found[1] ?? "");
    expect(names.length).toBeGreaterThan(15);
    for (const name of names) expect(kit, name).toMatch(new RegExp(`\\.${name}(?![\\w-])`));
    expect(said).toContain("desk-universal-view type=");
    const functions =
      /import \{ ([\w, ]+) \} from \\"\/_desk\/ui\.js/.exec(said)?.[1]?.split(", ") ?? [];
    expect(functions).toHaveLength(2);
    for (const name of functions) expect(ui, name).toHaveProperty(name, expect.any(Function));
  }
});

it("make and edit take the commands an app declares and say how its page answers them (#1999)", () => {
  type Arr = {
    type: string;
    maxItems: number;
    items: Record<string, unknown>;
    description: string;
  };
  for (const tool of [MAKE_TOOL, EDIT_TOOL]) {
    const props = (tool.args as { properties: Record<string, Arr> }).properties;
    const commands = props.commands;
    expect(commands).toMatchObject({ type: "array", maxItems: 12 });
    expect(commands?.items).toMatchObject({
      required: ["name", "title"],
      additionalProperties: false,
    });
    expect(commands?.description).toContain("desk.on(name, async (args) => result)");
    expect(commands?.description).toContain("[] takes them away");
    expect(commands?.description).toContain("before any await");
  }
  // A sketch shows something; an app declares commands.
  expect(JSON.stringify(SKETCH_TOOL.args)).not.toContain('"commands"');
  for (const tool of [MAKE_TOOL, SKETCH_TOOL])
    expect(JSON.stringify(tool.args)).toContain("desk.on(name, async (args) => result)");
});

it("make and edit take what an app may reach, and its page says how to use it (#2016)", () => {
  type Obj = { properties: Record<string, { properties?: Record<string, unknown> }> };
  for (const tool of [MAKE_TOOL, EDIT_TOOL]) {
    const props = (tool.args as Obj).properties;
    expect(props.permissions).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: {
        calendar: { enum: ["read", "change"] },
        files: { enum: ["read", "change"] },
        hosts: { type: "array", maxItems: 8 },
      },
    });
    expect(props.commands).toMatchObject({
      items: {
        properties: { readOnly: { type: "boolean" }, irreversible: { type: "boolean" } },
      },
    });
  }
  expect(JSON.stringify(SKETCH_TOOL.args)).not.toContain('"permissions"');
  const page = JSON.stringify(MAKE_TOOL.args);
  for (const part of [
    "desk.fetch(url",
    "desk.events(",
    "desk.saveEvent(",
    "desk.pick(",
    "desk.read(path)",
    "desk.write(path, text)",
    "desk.watch(key, (value, { by, touched })",
    "desk.light(element, by, isNew)",
  ])
    expect(page).toContain(part);
  expect(MAKE_TOOL.description).toContain("review");
});
