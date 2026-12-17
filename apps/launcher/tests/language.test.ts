// @vitest-environment jsdom
// The launcher speaks the desk's language and follows a change of it while it shows: the fixed words,
// the notes it made, and what was typed and which app is selected stay.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createLauncher } from "../ui/launcher.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const app = (id: string, name: string, more: object = {}) => ({
  id,
  status: "ready",
  enabled: true,
  manifest: { id, name, kind: "ui", surfaces: [{ id: "main", placement: "center" }] },
  ...more,
});

function mount(language: "ko" | "de") {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  let say = sayIn(language);
  const t = (id: string, params?: Record<string, string | number>) => say(id, params);
  let launcher: ReturnType<typeof createLauncher> | undefined;
  const view = createView(
    document,
    {
      type: (text) => launcher?.type(text),
      move: (step) => launcher?.move(step),
      launch: (id) => void launcher?.launch(id),
      close: () => launcher?.close(),
    },
    t,
  );
  view.columns = () => 3;
  label(document, t);
  view.status("");
  launcher = createLauncher(
    {
      call: async (method: string) =>
        method === "app.list"
          ? {
              apps: [
                app("endue.notes", "Notes"),
                app("endue.git", "Git", { status: "failed", error: "entry is missing" }),
              ],
            }
          : {},
      run: async () => {},
      show: () => {},
      hide: () => {},
      t,
    },
    view,
  );
  return {
    launcher,
    change(next: "ko" | "de") {
      say = sayIn(next);
      label(document, t);
      launcher?.speak();
    },
  };
}

const text = (id: string) => document.getElementById(id)?.textContent;

describe("the launcher's language", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "";
  });

  it("shows the page in the desk's language and again when it changes, keeping what was typed", async () => {
    const m = mount("ko");
    await m.launcher.toggle();
    const ko = sayIn("ko");
    expect(text("all-title")).toBe(ko("all"));
    expect(text("status")).toBe(ko("hint"));
    expect(document.getElementById("find")?.getAttribute("placeholder")).toBe(ko("find.example"));
    expect(document.getElementById("launcher")?.getAttribute("aria-label")).toBe(ko("title"));
    expect(document.querySelector(".reason")?.textContent).toBe(
      ko("tile.cannot", { reason: "entry is missing" }),
    );
    const find = document.getElementById("find") as HTMLInputElement;
    find.value = "g";
    find.dispatchEvent(new Event("input"));
    (document.querySelector('#all [data-app="endue.git"]') as HTMLElement).click();
    expect(text("status")).toBe(ko("status.cannot", { name: "Git", reason: "entry is missing" }));

    m.change("de");
    const de = sayIn("de");
    expect(text("all-title")).toBe(de("all"));
    expect(text("none-title")).toBe(de("none"));
    expect(text("show-all")).toBe(de("none.all"));
    expect(find.getAttribute("placeholder")).toBe(de("find.example"));
    expect(find.value).toBe("g");
    expect(text("status")).toBe(de("status.cannot", { name: "Git", reason: "entry is missing" }));
    expect(document.querySelector(".reason")?.textContent).toBe(
      de("tile.cannot", { reason: "entry is missing" }),
    );
    expect(document.title).toBe(de("title"));
  });
});
