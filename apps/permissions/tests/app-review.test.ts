// @vitest-environment jsdom
// The review of an app Eris made (ADR 0949): one prompt for all it declares, each permission marked
// new or the same as before, the hosts where what it reads can go said in a sentence, and its
// commands, each one that only reads or one that waits for the person. Don't allow is the default
// and answers the review; it is no refusal to take back in this app.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Permission, PermPromptData } from "../../../packages/bridge/src/index";
import { promptModel } from "../ui/model.js";
import { createView } from "../ui/view.js";
import { appInfo, type Handlers, MANAGE, mount } from "./harness";
import { say } from "./say";

const hosts: Permission = { permission: "net:fetch", hosts: ["api.open-meteo.com"] };
const calendar: Permission = {
  permission: "data:read",
  kinds: ["event"],
  sources: ["desk.calendar"],
};

const review = (promptId: string): PermPromptData =>
  ({
    promptId,
    caller: "local.weather",
    permission: hosts,
    duration: "always",
    review: {
      permissions: [
        { permission: calendar, new: false },
        { permission: hosts, new: true },
      ],
      hosts: ["api.open-meteo.com"],
      commands: [
        { id: "local.weather.forecast", title: "Forecast", readOnly: true },
        { id: "local.weather.share", title: "Share", readOnly: false },
      ],
    },
  }) as PermPromptData;

const core = (): Handlers => ({
  "app.list": () => ({ apps: [appInfo("local.weather", "Weather", "ui")] }),
  "events.subscribe": () => ({ subscriptionId: "sub-1" }),
  "perm.list": () => ({ grants: [] }),
  "perm.answer": () => ({}),
});

describe("the review of an app Eris made", () => {
  it("lists all it declares, what is new, where what it reads can go and its commands", async () => {
    const { host, view, settle } = await mount(core());
    host.emit({ event: "perm.prompt", data: review("p1") });
    await settle();
    expect(view.prompts.at(-1)).toMatchObject({
      promptId: "p1",
      title: "Review what Weather may reach",
      recommended: false,
      appReview: {
        items: [
          { permission: "Read your events", fresh: false },
          { permission: "Use the network", scope: "api.open-meteo.com", fresh: true },
        ],
        hosts: "What it reads can be sent to api.open-meteo.com.",
        commands: [
          { title: "Forecast", readOnly: true },
          { title: "Share", readOnly: false },
        ],
      },
    });
  });

  it("answers the review with Don't allow, and lists no refusal to take back", async () => {
    const { app, host, view, params, settle } = await mount(core());
    host.emit({ event: "perm.prompt", data: review("p1") });
    await settle();
    await app.answer("refuse");
    await settle();
    expect(params("perm.answer")).toEqual([{ promptId: "p1", granted: false, scope: MANAGE }]);
    expect(view.refused.at(-1) ?? []).toEqual([]);
    host.emit({ event: "perm.prompt", data: review("p2") });
    await settle();
    await app.answer("always");
    expect(params("perm.answer").at(-1)).toMatchObject({ promptId: "p2", granted: true });
  });

  it("draws the list with Don't allow in focus", () => {
    const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
    document.body.innerHTML = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));
    const view = createView(document, { key: () => false } as never, say);
    const apps = [appInfo("local.weather", "Weather", "ui")];
    view.prompt(promptModel(review("p1"), apps, 0, say));
    const box = document.getElementById("prompt-review") as HTMLElement;
    expect(box.hidden).toBe(false);
    expect((document.getElementById("prompt-what") as HTMLElement).hidden).toBe(true);
    expect((document.getElementById("prompt-why") as HTMLElement).hidden).toBe(true);
    // Its lead says how long Allow lasts, so the note that it lasts until revoked is left out.
    expect((document.getElementById("prompt-revoke") as HTMLElement).hidden).toBe(true);
    const rows = [...box.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toEqual([
      expect.stringContaining("Same as before"),
      expect.stringMatching(/api\.open-meteo\.com.*New/),
      "Forecast only reads",
      "Share waits for you when an agent runs it",
    ]);
    expect(box.querySelector(".desk-badge")?.textContent).toBe("New");
    expect(document.activeElement?.getAttribute("data-answer")).toBe("refuse");
    // A plain prompt after it shows one permission and its reason again.
    const plain = { ...review("p2"), review: undefined, reason: "To show the weather" };
    view.prompt(promptModel(plain as PermPromptData, apps, 0, say));
    expect(box.hidden).toBe(true);
    expect((document.getElementById("prompt-why") as HTMLElement).hidden).toBe(false);
    expect((document.getElementById("prompt-revoke") as HTMLElement).hidden).toBe(false);
  });
});
