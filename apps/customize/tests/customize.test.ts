import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";

const root = join(import.meta.dirname, "../../..");
const manifest = JSON.parse(
  readFileSync(join(root, "apps/customize/app.json"), "utf8"),
) as AppManifest;

describe("desk.customize", () => {
  it("is a policy that applies the person's changes to app pages by default", () => {
    expect(manifest.kind).toBe("policy");
    expect(manifest.contributes?.settings?.["desk.customize.enabled"]).toMatchObject({
      kind: "boolean",
      default: true,
    });
  });
});
