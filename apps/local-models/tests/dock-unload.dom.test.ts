// @vitest-environment jsdom
// Unload from the dock: an idle model goes, and its row leaves at the next sample; a model that is
// answering is unloaded only once the person says yes in a dialog that names it.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { type MountedDock, mountDock, OLLAMA_KEY } from "./dock-harness.js";

let mounted: MountedDock | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const unloads = (m: MountedDock) =>
  m.fake.requests.filter((r) => r.path === "/api/generate" && r.body?.keep_alive === 0);
const unloadButton = (m: MountedDock) =>
  m.row(OLLAMA_KEY)?.querySelector<HTMLButtonElement>(".lm-dock-unload");
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe("Unload in the dock", () => {
  it("Unload on an idle model unloads it and its row leaves at the next sample", async () => {
    // Two models: the other one keeps the samples coming.
    mounted = await mountDock();
    const m = mounted;
    await m.begin();
    const [first, other] = m.rowKeys();
    expect(first).toBe(OLLAMA_KEY);
    unloadButton(m)?.click();
    await until(
      () =>
        unloads(m).length === 1 &&
        !m.app.S.get().models.some(
          (x: { id: string; loaded?: boolean }) => x.id === "qwen3:8b" && x.loaded,
        ),
    );
    // Unloaded on its server, and the row is still there until the next sample.
    expect(unloads(m).map((r) => r.body.model)).toEqual(["qwen3:8b"]);
    expect(m.rowKeys()).toEqual([OLLAMA_KEY, other]);
    await m.pass(6000);
    expect(m.rowKeys()).toEqual([other]);
  });

  it("Unload on an answering model asks first", async () => {
    mounted = await mountDock({ servers: ["ollama"] });
    const m = mounted;
    await m.begin();
    const latest = m.live.latest();
    if (!latest) throw new Error("no sample");
    // A sample in which the model's server is answering a request.
    m.dock.draw({ ...latest, answering: true, busy: [OLLAMA_KEY] });
    unloadButton(m)?.click();
    await new Promise((r) => setTimeout(r, 20));
    const dialog = document.querySelector<HTMLElement>("[role=alertdialog]");
    expect(dialog?.querySelector("h2")?.textContent).toBe("Unload Qwen3 8B?");
    expect(unloads(m)).toHaveLength(0);
    // No: nothing is sent, and the model stays loaded.
    dialog?.querySelector<HTMLButtonElement>("button")?.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[role=alertdialog]")).toBeNull();
    expect(unloads(m)).toHaveLength(0);
    expect(
      m.app.S.get().models.find((x: { id: string; loaded?: boolean }) => x.id === "qwen3:8b")
        ?.loaded,
    ).toBe(true);
    // Yes: it goes.
    unloadButton(m)?.click();
    await new Promise((r) => setTimeout(r, 20));
    const yes = [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].at(
      -1,
    );
    expect(yes?.textContent).toBe("Unload");
    yes?.click();
    await until(() => unloads(m).length === 1);
    expect(unloads(m)).toHaveLength(1);
  });

  it("says which model stays loaded, and why", async () => {
    mounted = await mountDock({ servers: ["ollama"] });
    const m = mounted;
    await m.begin();
    // Its server is gone when Unload is pressed.
    m.fake.close();
    unloadButton(m)?.click();
    const said = () => m.dock.el.querySelector(".lm-dock-trouble .desk-error-title")?.textContent;
    await until(() => said() !== undefined);
    expect(said()).toContain("Qwen3 8B was not unloaded.");
    m.dock.el.querySelector<HTMLButtonElement>(".desk-error-close")?.click();
    expect(m.dock.el.querySelector<HTMLElement>(".lm-dock-trouble")?.hidden).toBe(true);
    expect(m.rowKeys()).toEqual([OLLAMA_KEY]);
  });
});
