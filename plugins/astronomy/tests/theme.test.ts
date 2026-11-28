import { expect, it } from "vitest";
import { lintPlugin } from "../../../scripts/ui-lint.mjs";

it("uses the shared Desk theme", () => expect(lintPlugin("astronomy")).toEqual([]));
