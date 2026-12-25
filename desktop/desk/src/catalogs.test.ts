// The app's own words (updates, the compositor's placeholders) come from its catalogs (#358, ADR 0250).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES, type UpdateStatus } from "@endue-ai/bridge";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { aboutText, rowFor } from "./updates";

const repo = join(import.meta.dirname, "../../..");
const read = (path: string) => JSON.parse(readFileSync(join(repo, path), "utf8")) as object;
const validate = new Ajv2020({ strict: true }).compile(read("specs/app/v0/messages.schema.json"));

describe("the app's catalogs", () => {
  it("the app's words come from its catalogs", () => {
    const en = read("desktop/desk/src/messages/en.json") as Record<string, unknown>;
    const ko = read("desktop/desk/src/messages/ko.json") as Record<string, unknown>;
    expect(validate(en), JSON.stringify(validate.errors)).toBe(true);
    expect(validate(ko), JSON.stringify(validate.errors)).toBe(true);
    expect(en["desk.compositor.loading"]).toBe("Loading…");
    expect(ko["desk.compositor.mapShow"]).toBe("캔버스 지도 보기");

    const status = {
      state: "available",
      channel: "stable",
      current: { version: "0.1.0" },
      release: { version: "0.2.0" },
    } as unknown as UpdateStatus;
    expect(rowFor(status, "en")?.text).toBe("endue 0.2.0 is available");
    expect(rowFor(status, "en")?.action?.label).toBe(en["desk.updates.download"]);
    expect(rowFor(status, "ko")?.text).toBe(
      String(ko["desk.updates.available"]).replace("{v}", "0.2.0"),
    );
    expect(aboutText(status, "en").body).toContain("stable");
  });

  it("every English line has a Korean one (SH-02)", () => {
    const en = read("desktop/desk/src/messages/en.json") as Record<string, unknown>;
    const ko = read("desktop/desk/src/messages/ko.json") as Record<string, unknown>;
    const missing = Object.keys(en).filter((id) => id !== "$schema" && !(id in ko));
    expect(missing).toEqual([]);
  });

  it("what the page and the shell both name has one name", () => {
    for (const lang of LANGUAGES) {
      const page = read(`desktop/desk/src/messages/${lang}.json`) as Record<string, string>;
      const shell = read(`desktop/desk/shell/messages/${lang}.json`) as Record<string, string>;
      const computer = read(`apps/computer/messages/${lang}.json`) as Record<string, string>;
      // Search endue's window, its frame and the tray's item; the banner's window and its page.
      expect(page["desk.palette.title"], lang).toBe(shell["desk.tray.search"]);
      expect(shell["desk.banner.title"], lang).toBe(computer["banner.window"]);
      // A command and the menu bar's item that does the same.
      expect(page["desk.updates.aboutCommand"], lang).toBe(shell["desk.menu.about"]);
      for (const word of ["copy", "cut", "paste"])
        expect(page[`desk.edit.${word}`], lang).toBe(shell[`desk.menu.${word}`]);
    }
  });
});
