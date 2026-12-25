import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "./english";

const app = join(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(join(app, "app.json"), "utf8"));

describe("app.json", () => {
  it("has its catalogs in the desk's six languages, and its titles are its English messages", () => {
    expect(manifest.messages).toBe("messages");
    expect(readdirSync(join(app, "messages")).sort()).toEqual(
      ["de", "en", "fr", "ja", "ko", "zh"].map((l) => `${l}.json`),
    );
    const english = catalog("en");
    for (const entry of [manifest.surfaces[0], ...manifest.contributes.commands]) {
      expect(entry.titleMessage).toBeTruthy();
      expect(english[entry.titleMessage]).toBe(entry.title);
    }
  });
});
