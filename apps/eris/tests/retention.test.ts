// @vitest-environment jsdom
// How long conversations are kept is the Eris app's setting (#1156, ADR 0575): it shows in Settings ›
// Apps under Eris, the window says what it is and leads there, and the person's choice holds: the
// app deletes through the core what was last changed before it (0 keeps everything).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AppInfo, AppManifest } from "../../../packages/bridge/src/index";
import { collect } from "../../../packages/runtime/src/policy";
import { declaredRows } from "../../../packages/runtime/src/settings-ui/declared";
import { say } from "./english";
import { mountWindow, NOW } from "./store-harness";

const KEY = "endue.eris.conversations.keep-days";
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const kept = [
  { id: "c-recent", title: "this week", updatedAt: daysAgo(2) },
  { id: "c-old", title: "last month", updatedAt: daysAgo(40) },
];

describe("the retention", () => {
  it("the retention is the Eris app's setting and Settings › Apps shows it", () => {
    const manifest = JSON.parse(readFileSync("apps/eris/app.json", "utf8")) as AppManifest;
    expect(manifest.contributes?.settings?.[KEY]).toMatchObject({
      kind: "integer",
      default: 0,
      minimum: 0,
    });
    const info: AppInfo = {
      id: "endue.eris",
      status: "ready",
      enabled: true,
      builtIn: true,
      revision: 1,
      manifest,
    };
    const policy = collect([info]);
    expect(policy.settings[KEY]?.owner).toBe("endue.eris");
    const hub = { policy, apps: [info], settings: undefined } as unknown as Parameters<
      typeof declaredRows
    >[0];
    const rows = declaredRows(hub).filter((row) => row.section === "apps");
    expect(rows.map((row) => [row.key, row.group])).toContainEqual([KEY, "Eris"]);
  });

  it("conversations older than the person's retention go; 0 keeps them", async () => {
    const month = mountWindow({ conversations: kept, keepDays: 30 });
    await month.conversations();
    expect(month.core.called("settings.get")[0]).toEqual({ key: "conversations.keep-days" });
    expect(month.core.called("brain.conversations.delete")).toEqual([
      { conversationId: "c-old", scope: { permission: "brain:converse" } },
    ]);
    expect(month.rows()).toEqual(["this week"]);

    for (const keepDays of [0, undefined]) {
      const forever = mountWindow({ conversations: kept, keepDays });
      await forever.conversations();
      expect(forever.core.called("brain.conversations.delete")).toEqual([]);
      expect(forever.rows()).toEqual(["this week", "last month"]);
    }
  });

  it("the window says how long they are kept, and Change opens Settings at the row", async () => {
    const forever = mountWindow({ conversations: kept });
    await forever.conversations();
    expect(forever.el("#kept-text").textContent).toBe(say("conversations.keptForever"));

    const month = mountWindow({ conversations: kept, keepDays: 30 });
    await month.conversations();
    expect(month.el("#kept-text").textContent).toBe(say("conversations.keptDays", { days: 30 }));
    await month.press("#keep-change");
    expect(month.commands.run).toHaveBeenCalledWith("desk.settings.open", {
      section: "apps",
      row: KEY,
    });
  });
});
