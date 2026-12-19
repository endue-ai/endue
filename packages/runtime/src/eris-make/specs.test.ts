import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { KEEP_TOOL, MAKE_TOOL, REMOVE_TOOL, SKETCH_TOOL } from "./specs";

const schema = new URL("../../../../specs/bridge/v0/cmd.schema.json", import.meta.url);
const limit = JSON.parse(readFileSync(schema, "utf8")).$defs.CmdRegisterParams.properties
  .description.maxLength;

it.each(Object.entries({ MAKE_TOOL, SKETCH_TOOL, KEEP_TOOL, REMOVE_TOOL }))(
  "keeps %s within the command registration contract",
  (_, tool) => {
    expect([...tool.description].length).toBeLessThanOrEqual(limit);
  },
);
