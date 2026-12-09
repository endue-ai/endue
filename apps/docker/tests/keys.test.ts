import { describe, expect, it } from "vitest";
import { groupsOf, lineOf } from "../ui/key-help.js";
import { actionFor, BINDINGS, hints, LISTS, pressOf, VIEW_ONLY } from "../ui/keys.js";
import { parseContainers } from "../ui/parse-list.js";
import { PS } from "./fixtures";
import { mount } from "./harness";
import { html, surface } from "./surface";
import { useEnglish } from "./words";

useEnglish();

const [, db, scratch] = parseContainers(PS);
const item = (c: typeof db) =>
  c && ({ kind: "container", id: c.id, name: c.name, state: c.state, project: c.project } as const);

/** The containers list on the surface, the cursor on the row of `name`. */
function onContainer(name: string) {
  const s = surface();
  s.view.show("containers", "");
  s.view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
  s.cursor()?.focus();
  const on = () => {
    const at = s.view.selection();
    return at?.kind === "container" && at.name === name;
  };
  for (let i = 0; i < 10 && !on(); i++) s.cursor()?.key("ArrowDown");
  expect(on(), name).toBe(true);
  const buttons = () => s.byId("hints").all("button");
  const said = () => s.byId("hints").textContent.replace(/\s+/g, " ").trim();
  return { ...s, buttons, said };
}

describe("the key line", () => {
  it("the key line holds the keys a running and a stopped container take", () => {
    const running = lineOf("containers", { item: item(db), state: "running", open: false });
    expect(running.map((k) => `${k.cap} ${k.word}`)).toEqual([
      "↵ Detail",
      "l Logs",
      "e Shell",
      "x Stop",
      "r Restart",
    ]);
    const stopped = lineOf("containers", { item: item(scratch), state: "exited", open: false });
    expect(stopped.map((k) => `${k.cap} ${k.word}`)).toEqual([
      "↵ Detail",
      "l Logs",
      "s Start",
      "r Restart",
    ]);
    // An empty list: the list's own keys. Every key is the one the list binds, five at most.
    expect(
      lineOf("containers", { item: undefined, state: "", open: false }).map((k) => k.cap),
    ).toEqual(["/", "g"]);
    for (const view of Object.keys(BINDINGS) as Array<keyof typeof BINDINGS>)
      for (const k of lineOf(view, { item: undefined, state: "", open: false })) {
        expect(
          actionFor(
            view,
            pressOf({ key: k.key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }),
          ),
          view,
        ).toBe(k.action);
      }
    // On the surface: the row's name first, then its keys as buttons, then ? All keys.
    expect(onContainer("shop-db-1").said()).toBe(
      "shop-db-1 ↵ Detail l Logs e Shell x Stop r Restart",
    );
    const stoppedLine = onContainer("scratch");
    expect(stoppedLine.said()).toBe("scratch ↵ Detail l Logs s Start r Restart");
    expect(stoppedLine.buttons().map((b) => b.attributes["aria-keyshortcuts"])).toEqual([
      "Enter",
      "l",
      "s",
      "r",
    ]);
    // ? All keys ends the line, beside it rather than in it: it always shows.
    expect(stoppedLine.byId("keys-btn").parent).toBe(stoppedLine.byId("hints").parent);
    expect(html).toMatch(
      /id="keys-btn"[^>]*><kbd class="desk-kbd">\?<\/kbd><span data-t="keys.all">All keys<\/span><\/button>/,
    );
  });

  it("each key line button runs its key's action", () => {
    for (const name of ["shop-db-1", "scratch"]) {
      const s = onContainer(name);
      for (const [index, button] of s.buttons().entries()) {
        const key = button.dataset.key ?? "";
        s.cursor()?.key(key);
        const pressed = s.acts.at(-1);
        s.acts.length = 0;
        s.buttons()[index]?.fire("click");
        // The keys go back to the list, then the button does what its key does.
        expect(s.doc.activeElement).toBe(s.cursor());
        expect(s.acts.at(-1), `${name}: ${key}`).toEqual(pressed);
      }
    }
    const s = onContainer("scratch");
    expect(s.buttons().map((b) => b.dataset.key)).toEqual(["Enter", "l", "s", "r"]);
    s.buttons()[2]?.fire("click");
    expect(s.acts.at(-1)).toEqual(["start"]);
    // ? All keys opens the card, like ?.
    s.byId("keys-btn").fire("click");
    expect(s.byId("keys").hidden).toBe(false);
  });

  it("the keys card lists every binding once, under headings", () => {
    for (const view of Object.keys(BINDINGS) as Array<keyof typeof BINDINGS>) {
      const groups = groupsOf(view);
      const listed = groups.flatMap((g) => g.entries.flatMap((e) => e.keys));
      expect([...listed].sort(), view).toEqual(BINDINGS[view].map((b) => b.key).sort());
      expect(new Set(listed).size, view).toBe(listed.length);
      for (const g of groups)
        for (const e of g.entries) expect(e.word, `${view} ${e.cap}`).not.toBe("");
    }
    expect(groupsOf("containers").map((g) => g.title)).toEqual(["This container", "Open", "List"]);
    expect(
      groupsOf("containers").flatMap((g) => g.entries.map((e) => `${e.cap} ${e.word}`)),
    ).toContain("1–6 Lists");
    const s = onContainer("scratch");
    s.cursor()?.key("?");
    const card = s.byId("keys");
    expect(card.all("h3").map((h) => h.textContent.trim())).toEqual([
      "This container",
      "Open",
      "List",
    ]);
    expect(card.textContent.replace(/\s+/g, " ")).toContain("1–6 Lists");
  });
});

const press = (key: string, extra: Partial<{ mod: boolean; alt: boolean }> = {}) => ({
  key,
  mod: false,
  shift: key !== key.toLowerCase(),
  alt: false,
  ...extra,
});

describe("keys", () => {
  it("maps single letters per view and leaves every chord to the desk", () => {
    expect(actionFor("containers", press("s"))).toBe("start");
    expect(actionFor("containers", press("D"))).toBe("remove");
    expect(actionFor("images", press("D"))).toBe("removeImage");
    expect(actionFor("compose", press("u"))).toBe("up");
    expect(actionFor("logs", press("f"))).toBe("toggleFollow");
    expect(actionFor("inspect", press("q"))).toBe("back");
    expect(actionFor("volumes", press("4"))).toBe("images");
    expect(actionFor("containers", press("s", { mod: true }))).toBeUndefined();
    expect(actionFor("containers", press("s", { alt: true }))).toBeUndefined();
    expect(actionFor("logs", press("1"))).toBeUndefined();
  });

  it("opens on the overview at 1, marks with Space, sorts with S, and leaves Tab alone", () => {
    expect(LISTS).toEqual(["overview", "containers", "compose", "images", "volumes", "networks"]);
    expect(actionFor("overview", press("1"))).toBe("overview");
    expect(actionFor("overview", press("Enter"))).toBe("activate");
    expect(actionFor("overview", press("c"))).toBe("switchContext");
    expect(actionFor("containers", press(" "))).toBe("mark");
    expect(actionFor("containers", press("M"))).toBe("markAll");
    expect(actionFor("containers", press("/"))).toBe("search");
    expect(actionFor("containers", press("S"))).toBe("nextSort");
    expect(actionFor("containers", press("w"))).toBe("openPort");
    expect(actionFor("containers", press("ArrowLeft"))).toBe("collapse");
    expect(actionFor("images", press("B"))).toBe("build");
    expect(actionFor("images", press("h"))).toBe("history");
    expect(actionFor("inspect", press("]"))).toBe("nextTab");
    expect(actionFor("inspect", press("y"))).toBe("copyOut");
    expect(actionFor("logs", press("w"))).toBe("toggleWrap");
    for (const view of Object.keys(BINDINGS))
      expect(actionFor(view as keyof typeof BINDINGS, press("Tab")), view).toBeUndefined();
  });

  it("lists the labelled keys of a view as its hint line, and all of them for the keys panel", () => {
    expect(hints("volumes")).toBe(
      "D remove · X prune · / search · M mark all · S sort · Z reverse · g refresh · ? keys · 1–6 lists",
    );
    expect(hints("logs")).toBe(
      "f follow · t times · w wrap · / search · c clear · g reload · ] tabs · q back · ? keys",
    );
    expect(hints("containers")).toContain("↵ detail");
    const card = (view: keyof typeof BINDINGS) =>
      groupsOf(view).flatMap((g) => g.entries.map((e) => `${e.cap} ${e.word}`));
    expect(card("containers")).toContain("Space Mark");
    expect(card("overview")).not.toContain("Space Mark");
  });

  it("gives every key an action the controller or the view answers", async () => {
    const m = await mount();
    for (const [view, bindings] of Object.entries(BINDINGS))
      for (const { action } of bindings)
        if (!VIEW_ONLY.has(action))
          expect(typeof m.keys[action], `${view}: ${action}`).toBe("function");
    for (const action of ["query", "sort", "goto", "paneTab", "openPortOf", "browse", "focused"])
      expect(typeof m.keys[action], action).toBe("function");
  });

  it("reads Meta or Control as Mod", () => {
    expect(
      pressOf({ key: "k", metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }),
    ).toEqual({
      key: "k",
      mod: true,
      shift: false,
      alt: false,
    });
  });
});
