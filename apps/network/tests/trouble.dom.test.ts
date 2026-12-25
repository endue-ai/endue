// @vitest-environment jsdom
// What the page says when something does not go through: a look the system stops (over the tabs, with
// what the last look found still there), a check the person does not allow (over the foot) and a
// store that does not read or write.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../ui/app.js";
import { parseOui } from "../ui/oui.js";
import { createStore } from "../ui/store.js";
import { createView } from "../ui/view.js";
import * as F from "./fixtures";
import { englishT, fakeBridge, macRunner } from "./harness";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const CAMERA = "00:bc:99:12:34:56";
const fails = (code: string, message: string) => () => {
  throw Object.assign(new Error(message), { code });
};
const EIO = "Input/output error (os error 5)";

async function page(handlers: Parameters<typeof fakeBridge>[0] = {}) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const t = await englishT();
  const bridge = fakeBridge(handlers);
  /** Programs that fail now, by name. */
  const broken = new Set<string>();
  const mac = macRunner();
  const runner = {
    run: (program: string, args: string[]) =>
      broken.has(program)
        ? Promise.reject(Object.assign(new Error(EIO), { code: "io_error" }))
        : mac.run(program, args),
  };
  let app: ReturnType<typeof createApp> | null = null;
  const view = createView(doc, (action, detail) => void app?.act(action, detail));
  view.words(t);
  app = createApp({
    bridge,
    runner: runner as never,
    store: createStore(bridge, (error) => app?.unsaved(error)),
    oui: () => parseOui(F.OUI),
    t,
    language: () => "en",
    platform: "mac",
    view,
    timers: { set: (() => 0) as never, clear: () => {} },
  });
  const $ = (id: string) => doc.getElementById(id) as HTMLElement;
  const title = (id: string) => $(id).querySelector(".desk-error-title")?.textContent;
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await app?.net.scan();
  };
  return { app, bridge, broken, $, title, settle };
}

describe("a look that does not finish", () => {
  it("says why over the tabs, never that nobody is there, and looks again when asked", async () => {
    const { app, broken, $, title, settle } = await page();
    broken.add("route");
    await app.start();
    expect(title("problem")).toBe("The scan did not finish");
    expect($("problem").textContent).toContain("The system reported a read or write error.");
    expect($("problem").querySelector("details pre")?.textContent).toContain(EIO);
    expect($("here").textContent).toBe("");
    expect($("panel-map").textContent).toBe("");
    await app.act("tab", { tab: "checkup" });
    expect($("panel-checkup").textContent).toBe("Checkup");
    await app.act("tab", { tab: "map" });

    broken.clear();
    $("problem").querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
    await settle();
    expect($("problem").hidden).toBe(true);
    expect($("panel-map").querySelectorAll(".room").length).toBeGreaterThan(3);
  });

  it("keeps the devices of the last look", async () => {
    const { app, broken, $, title } = await page();
    await app.start();
    const before = $("panel-map").querySelectorAll(".room").length;
    broken.add("arp");
    await app.act("scan", {});
    expect(title("problem")).toBe("The scan did not finish");
    expect($("panel-map").querySelectorAll(".room")).toHaveLength(before);
    expect($("here").textContent).toContain("192.168.0.0/24");
  });

  it("says it in the Wi-Fi tab when only the Wi-Fi was not read", async () => {
    const { app, broken, $, title } = await page();
    broken.add("profiler");
    await app.start();
    await app.act("tab", { tab: "channels" });
    expect($("problem").hidden).toBe(true);
    expect(title("panel-channels")).toBe("The Wi-Fi channels could not be read");
    expect($("panel-channels").querySelector(".desk-empty")).toBeNull();
  });
});

describe("a check, a name and an answer", () => {
  it("waits for the person where a check is not allowed, until the next thing is asked", async () => {
    const { app, $, title } = await page({ "perm.request": () => ({ granted: false }) });
    await app.start();
    await app.act("admin-yes", {});
    await app.act("check", { mac: CAMERA });
    expect(title("notice")).toContain("Not allowed to connect to the ports of 192.168.0.23.");
    expect($("notice").querySelector("[data-tone=attention]")).not.toBeNull();
    expect($("status").textContent).toContain("Scanned at");
    await app.act("listen", {});
    expect($("notice").textContent).toBe("");
  });

  it("keeps the name on screen and says that it was not saved", async () => {
    const { app, bridge, $, title } = await page();
    await app.start();
    bridge.fail("store.set", fails("io_error", "No space left on device (os error 28)"));
    await app.act("who-save", { mac: CAMERA, name: "Door camera", kind: "camera", mine: true });
    expect($("panel-map").textContent).toContain("Door camera");
    expect(title("notice")).toContain("What you see here was not saved.");
    expect($("notice").querySelector("[data-tone=warning]")).not.toBeNull();
  });

  it("writes nothing over what it could not read", async () => {
    const { app, bridge, title } = await page({ "store.get": fails("io_error", EIO) });
    await app.start();
    expect(title("problem")).toBe("The scan did not finish");
    expect(bridge.calls.filter((c) => c.method === "store.set")).toEqual([]);
  });
});
