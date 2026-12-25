// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewModel } from "../ui/model.js";
import { createView } from "../ui/view.js";
import "./english";
import { computer, mount, say } from "./harness";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

/** The app's page in the test document, a view on it, and what it asked the controller. */
function dom() {
  const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? "";
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "");
  const acts: unknown[][] = [];
  const view = createView(document, (action, ...args) => {
    acts.push([action, ...args]);
    if (action === "send") return { ending: "done" };
  });
  return { view, acts };
}

/** A view model from a mounted app whose state the test sets up. */
async function model(setup?: (m: Awaited<ReturnType<typeof mount>>) => Promise<unknown>) {
  const m = await mount();
  await setup?.(m);
  await m.settle();
  return m.view.latest();
}

const $ = (selector: string) => document.querySelector(selector) as HTMLElement;
const $$ = (selector: string) => [...document.querySelectorAll(selector)] as HTMLElement[];
const key = (k: string, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

describe("the view", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("draws five tabs and shows one view at a time; number keys change it", async () => {
    const { view, acts } = dom();
    const vm = await model();
    view.render(vm);
    expect($("#tab-agents").getAttribute("aria-selected")).toBe("true");
    expect($("#view-chat").hidden).toBe(true);
    view.render({ ...vm, view: "board" });
    expect($("#view-board").hidden).toBe(false);
    expect($("#view-agents").hidden).toBe(true);
    key("2");
    $("#tab-activity").click();
    expect(acts).toEqual([
      ["show", "chat"],
      ["show", "activity"],
    ]);
  });

  it("tabs carry their names, with the key in the title and aria-keyshortcuts", async () => {
    const { view, acts } = dom();
    view.render(await model());
    const names = ["agents", "chat", "compare", "board", "activity"].map((n) => say(`tab.${n}`));
    const tabs = $$("#tabs button");
    expect(tabs.map((b) => b.textContent)).toEqual(names);
    expect(tabs.map((b) => b.getAttribute("aria-keyshortcuts"))).toEqual(["1", "2", "3", "4", "5"]);
    expect(tabs.map((b) => b.title)).toEqual(names.map((name, i) => `${name} (${i + 1})`));
    key("2");
    expect(acts).toEqual([["show", "chat"]]);
  });

  it("the head sentence counts installed programs and names the access", async () => {
    const { view } = dom();
    const head = () => $("#head").textContent;
    view.render((await mount({ script: computer({}) })).view.latest());
    const read = say("access.readOnly");
    expect(head()).toBe(`${say("found.count", { found: 0, total: 8 })} · ${read}`);
    // Two installed, one of them answering now.
    const m = await mount({ script: computer({ claude: { hang: true }, codex: {} }) });
    void m.talk.send("slow");
    await m.settle();
    view.render(m.view.latest());
    const two = say("found.count", { found: 2, total: 8 });
    expect(head()).toBe(`${two} · ${read} · ${say("found.busy", { count: 1 })}`);
    const open = await mount({ init: { "endue.local-agents.access": "agent" } });
    view.render(open.view.latest());
    expect(head()).toBe(`${two} · ${say("access.agent")}`);
    // Its header: the app's name (the window's title too, so kept for readers and not drawn), the state, the tabs.
    expect(
      $("body > header > .desk-header .desk-header-title + #head.desk-header-desc"),
    ).not.toBeNull();
    expect($("body > header > .desk-header + #tabs")).not.toBeNull();
    const h1 = $("h1");
    expect(h1.textContent).toBe(say("title"));
    expect(h1.classList.contains("desk-header-title")).toBe(true);
    expect(h1.classList.contains("sr-only")).toBe(true);
  });

  it("installed and ready to install are two sections", async () => {
    const { view, acts } = dom();
    const heads = () =>
      $$("#agents-list h2")
        .filter((h) => !h.closest("[hidden]"))
        .map((h) => h.textContent);
    // Two installed: their cards, then a one-line row for each of the other six.
    view.render(await model());
    expect(heads()).toEqual([`${say("agents.installed")}2`, `${say("agents.missing")}6`]);
    const cards = $$("#agents-list .agent");
    expect(cards.map((c) => c.querySelector("strong")?.textContent)).toEqual([
      "Claude Code",
      "Codex",
    ]);
    expect(cards[0]?.textContent).toContain("2.0.14");
    expect(cards[0]?.textContent).toContain(say("guard.flag", { note: say("note.claude") }));
    const rows = $$("#agents-list .install-row");
    expect(rows.map((r) => r.querySelector("strong")?.textContent)).toEqual([
      "Gemini CLI",
      "Grok CLI",
      "Qwen Code",
      "Copilot CLI",
      "Cursor Agent",
      "OpenCode",
    ]);
    const gemini = rows[0] as HTMLElement;
    const command = gemini.querySelector("code") as HTMLElement;
    expect(command.textContent).toBe("npm install -g @google/gemini-cli");
    expect(command.title).toBe("npm install -g @google/gemini-cli");
    expect(gemini.querySelector(".vendor")?.textContent).toBe("Google");
    expect(gemini.querySelector("button")?.textContent).toBe(say("act.copy"));
    expect(rows.every((r) => !r.querySelector(".badge"))).toBe(true);
    // Where the app looked is said once, under the heading, not on every row.
    expect(rows.every((r) => !r.querySelector(".looked"))).toBe(true);
    const looked = $$("#agents-missing .looked");
    expect(looked).toHaveLength(1);
    expect(
      looked[0]?.textContent?.startsWith(
        `${say("agents.looked", { count: 15 })}: ~/.local/bin, ~/.claude/local, `,
      ),
    ).toBe(true);
    expect((looked[0] as HTMLElement).title.split("\n")).toHaveLength(15);
    expect($("#agents-bar").textContent).toContain(say("agents.folder"));
    cards[1]?.querySelector<HTMLElement>(".actions button")?.click();
    key("ArrowDown", $("#agents-list"));
    key("Enter", $("#agents-list"));
    // Enter on a program that is not installed has nothing to chat with.
    key("ArrowDown", $("#agents-list"));
    key("Enter", $("#agents-list"));
    expect(acts).toEqual([
      ["useAgent", "codex"],
      ["useAgent", "codex"],
    ]);

    // None installed: the empty section says so beside Look again.
    const none = await mount({ script: computer({}) });
    view.render(none.view.latest());
    expect(heads()).toEqual([`${say("agents.installed")}0`, `${say("agents.missing")}8`]);
    expect($("#agents-installed").textContent).toContain(say("agents.none"));
    const again = $$("#agents-list button").filter((b) => b.textContent === say("act.lookAgain"));
    expect(again).toHaveLength(1);
    expect($$("#agents-bar button").filter((b) => !b.hidden)).toHaveLength(0);
    again[0]?.click();
    expect(acts.at(-1)).toEqual(["detect"]);

    // All eight installed: no section of programs to install.
    const all = await mount({
      script: computer(
        Object.fromEntries(
          ["claude", "codex", "gemini", "grok", "qwen", "copilot", "cursor-agent", "opencode"].map(
            (c) => [c, { stdout: "ok\n" }],
          ),
        ),
      ),
    });
    view.render(all.view.latest());
    expect(heads()).toEqual(["Installed8"]);
    expect($$("#agents-list .agent")).toHaveLength(8);
    expect($$("#agents-list .install-row")).toHaveLength(0);
  });

  it("Copy and c put the install command on the clipboard", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    });
    const { view } = dom();
    const vm = await model();
    view.render(vm);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ticks = async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    };
    try {
      $("#agent-grok button").click();
      await ticks();
      expect(copied).toEqual(["npm install -g @vibe-kit/grok-cli"]);
      expect($("#agent-grok button").textContent).toBe(say("act.copied"));
      // It still says so after a paint, then goes back after two seconds.
      view.render(structuredClone(vm));
      expect($("#agent-grok button").textContent).toBe(say("act.copied"));
      vi.advanceTimersByTime(2000);
      expect($("#agent-grok button").textContent).toBe(say("act.copy"));
      // c copies the selected row's: Claude Code, Codex, then Gemini CLI.
      key("ArrowDown", $("#agents-list"));
      key("ArrowDown", $("#agents-list"));
      key("c", $("#agents-list"));
      await ticks();
      expect(copied.at(-1)).toBe("npm install -g @google/gemini-cli");
      expect($("#agent-gemini button").textContent).toBe(say("act.copied"));
      // An installed program has nothing to copy. (The earlier tests' views still hear keys on
      // the document, so this view's own buttons are what is looked at.)
      vi.advanceTimersByTime(2000);
      key("Home", $("#agents-list"));
      key("c", $("#agents-list"));
      await ticks();
      expect($("#agent-claude").getAttribute("aria-selected")).toBe("true");
      expect($$("#agents-list [data-copy]").map((b) => b.textContent)).not.toContain(
        say("act.copied"),
      );
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, "clipboard");
    }
    // A page that may not write the clipboard says the command instead.
    $("#agent-qwen button").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const command = "npm install -g @qwen-code/qwen-code";
    expect($("#status").textContent).toBe(`${say("agents.copyFailed")} ${command}`);
    expect($("#status code").textContent).toBe(command);
    expect($("#agent-qwen button").textContent).toBe(say("act.copy"));
  });

  it("views that need an agent are locked while none is installed", async () => {
    const tabs = ["chat", "compare", "board", "activity"];
    const locked = () =>
      tabs.filter((t) => $(`#tab-${t}`).getAttribute("aria-disabled") === "true");
    // Nothing installed and nothing saved: four tabs locked, their keys and clicks do nothing.
    const { view, acts } = dom();
    const none = await mount({ script: computer({}) });
    none.app.show("board");
    await none.settle();
    const vm = none.view.latest();
    expect(vm.view).toBe("agents");
    view.render(vm);
    expect(locked()).toEqual(tabs);
    // A locked tab says why on hover instead of naming its key, which does nothing; it keeps the key.
    expect($("#tab-chat").title).toBe(say("tab.locked"));
    expect($("#tab-chat").getAttribute("aria-keyshortcuts")).toBe("2");
    expect($("#tab-agents").getAttribute("aria-disabled")).toBeNull();
    expect($("#tab-agents").title).toBe(say("tab.hint", { name: say("tab.agents"), key: 1 }));
    expect($("#locked").hidden).toBe(false);
    expect($("#locked").textContent).toBe(say("locked.note"));
    expect($("#view-agents").hidden).toBe(false);
    for (const k of ["2", "3", "4", "5"]) key(k);
    for (const t of tabs) $(`#tab-${t}`).click();
    key("1");
    expect(acts).toEqual([["show", "agents"]]);

    // A saved conversation keeps Chat open.
    const saved = await mount({
      script: computer({}),
      store: {
        "chat.claude": {
          agent: "claude",
          session: "",
          model: "",
          messages: [{ id: "m1", role: "user", text: "Hello", at: 1 }],
        },
      },
    });
    view.render(saved.view.latest());
    expect(locked()).toEqual(["compare", "board", "activity"]);
    key("2");
    expect(acts.at(-1)).toEqual(["show", "chat"]);

    // With one installed every view opens.
    view.render(await model());
    expect(locked()).toEqual([]);
    expect($("#tab-chat").title).toBe(say("tab.hint", { name: say("tab.chat"), key: 2 }));
    expect($("#locked").hidden).toBe(true);
    key("4");
    expect(acts.at(-1)).toEqual(["show", "board"]);
  });

  it("draws the conversation and sends with Enter, a new line with Shift+Enter", async () => {
    const { view, acts } = dom();
    const vm = await model(async (m) => {
      m.app.show("chat");
      await m.talk.send("What does b.ts export?");
    });
    view.render(vm);
    const root = $("#workspace").shadowRoot!;
    expect(
      [...root.querySelectorAll("[data-turn]")].map((m) => m.getAttribute("data-role")),
    ).toEqual(["user", "assistant", "tool", "assistant"]);
    expect([...root.querySelectorAll("desk-markdown")].at(-1)?.shadowRoot?.textContent).toContain(
      "It exports two functions.",
    );
    expect(root.querySelector(".tool-line")?.textContent).toBe("Read/a/b.ts");
    const agents = [...root.querySelectorAll<HTMLElement>("[data-session-key]")];
    expect(agents).toHaveLength(8);
    expect(agents.find((a) => a.getAttribute("aria-current") === "true")?.dataset.agent).toBe(
      "claude",
    );
    const input = $("#chat-input") as HTMLTextAreaElement;
    input.value = "line one";
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }),
    );
    expect(acts).toEqual([]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(acts).toEqual([["send", "line one", "claude"]]);
    await Promise.resolve();
    expect(input.value).toBe("");
    // Keys in the composer are text, not commands.
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }));
    expect(acts).toHaveLength(1);
    key("n");
    expect(acts.at(-1)).toEqual(["newChat"]);
  });

  it("keeps a message's element while it does not change", async () => {
    const { view } = dom();
    const vm = await model(async (m) => {
      m.app.show("chat");
      await m.talk.send("hi");
    });
    view.render(vm);
    const root = $("#workspace").shadowRoot!;
    const first = root.querySelector("[data-turn]");
    expect(first).toBeTruthy();
    view.render(structuredClone(vm));
    expect(root.querySelector("[data-turn]")).toBe(first);
  });

  it("draws the comparison as one pane per agent", async () => {
    const { view } = dom();
    view.render(await model((m) => m.talk.compare("What is here?")));
    expect($$("#compare-panes .pane strong").map((s) => s.textContent)).toEqual([
      "Claude Code",
      "Codex",
    ]);
    expect($("#compare-send").textContent).toBe(say("compare.ask", { count: 2 }));
  });

  it("draws the board's columns, and a drop moves the card there", async () => {
    const { view, acts } = dom();
    const vm = await model(async (m) => {
      m.app.show("board");
      await m.tasks.addCard({ title: "Notes", prompt: "Write them" });
    });
    view.render(vm);
    expect($$(".column h2").map((h) => h.textContent)).toEqual(
      ["todo", "running", "done", "failed"].map((c, i) => `${say(`column.${c}`)}${i ? 0 : 1}`),
    );
    const card = $(".card");
    expect(card.getAttribute("draggable")).toBe("true");
    expect($("#card-detail").hidden).toBe(false);
    const done = $(".column.done");
    const drop = new Event("drop", { bubbles: true }) as Event & {
      dataTransfer: unknown;
      clientY: number;
    };
    Object.assign(drop, { dataTransfer: { getData: () => vm.board.selected }, clientY: 0 });
    done.dispatchEvent(drop);
    expect(acts.at(-1)).toEqual(["moveCard", vm.board.selected, "done", undefined]);
    key("r");
    key("]");
    expect(acts.slice(-2)).toEqual([
      ["runCard", vm.board.selected],
      ["shiftCard", vm.board.selected, 1],
    ]);
  });

  it("adds a card from the form, with the agent picked", async () => {
    const { view, acts } = dom();
    const vm = await model((m) => Promise.resolve(m.app.show("board")));
    view.render(vm);
    ($("#card-prompt") as HTMLTextAreaElement).value = "Summarise the README";
    ($("#card-agent") as HTMLSelectElement).value = "codex";
    $("#card-add-run").click();
    expect(acts).toEqual([
      ["addCard", { title: "", prompt: "Summarise the README", agent: "codex", run: true }],
    ]);
  });

  it("lists the runs and opens one", async () => {
    const { view, acts } = dom();
    const m = await mount({ script: computer() });
    await m.talk.ask("one", "codex");
    m.app.show("activity");
    const vm: ViewModel = m.view.latest();
    view.render(vm);
    expect($$(".run").map((r) => r.textContent)).toEqual([expect.stringContaining("Codex")]);
    expect($("#run-detail").textContent).toContain(
      "codex exec --json --skip-git-repo-check --sandbox read-only <prompt>",
    );
    key("x", $("#activity-list"));
    expect(acts).toEqual([["stopRun", vm.activity.runs[0]?.id]]);
  });
});
