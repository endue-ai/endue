// @vitest-environment jsdom
// Eris's seat at the top centre (issue 1791, ADR 0841): with `desk.shell.edges` `eris` it says how
// she stands in the sentence her island says over other apps (ADR 0832), takes the warning tone
// while a question waits, and a press drops her task panel. During her spoken turn it says what
// she hears, thinks and answers, then how the work stands again (issue 1826, ADR 0871).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asksFor } from "../eris/asks";
import { turnFor } from "../eris/desk-turn";
import type { HudView } from "../eris/hud";
import { islandNow } from "../eris/island";
import { helper, task } from "../islands/fixtures";
import type { ShellCtx } from "./context";
import { mountSeat } from "./Seat";
import { emptyState, Store } from "./state";

const tr = (key: string) => key;
const turn = (over: Partial<HudView>): HudView => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});
const ask = (id: string, from?: string) => ({
  id,
  kind: "approval" as const,
  line: "Run it?",
  tier: 2 as const,
  ...(from ? { from } : {}),
});

describe("Eris's seat", () => {
  let root: HTMLDivElement;
  let store: Store;
  let dispose: () => void;
  let edges: string | undefined;
  const run = vi.fn(async (_id: string, _args?: unknown) => undefined);

  beforeEach(() => {
    run.mockClear();
    edges = "eris";
    store = new Store(emptyState("en"));
    root = document.createElement("div");
    document.body.append(root);
    const ctx = {
      store,
      tr,
      runtime: {
        commands: { run, list: () => [] },
        notify: vi.fn(),
        settings: { get: (key: string) => (key === "desk.shell.edges" ? edges : undefined) },
      },
    } as unknown as ShellCtx;
    dispose = mountSeat(root, ctx);
  });

  afterEach(() => {
    dispose();
    root.remove();
  });

  const seat = () => root.querySelector<HTMLElement>(".eris-seat") as HTMLElement;
  const button = () => seat().querySelector<HTMLButtonElement>("button") as HTMLButtonElement;
  const text = (part: string) => seat().querySelector<HTMLElement>(part)?.textContent;

  it("says she rests while nothing is at work, beside her orb", () => {
    expect(seat().dataset.ring).toBe("rest");
    expect(text(".eris-seat-line")).toBe("Eris is resting");
    expect(seat().querySelector(".eris-seat-note")).toBeNull();
    expect(seat().querySelector("svg.talk-orb")).not.toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Eris is resting");
    // A popover part: the compositor draws it above every window and lets it hear the pointer.
    expect(seat().classList.contains("popover")).toBe(true);
  });

  it("says who works, and how much of the handed work has ended, as her island does", () => {
    store.set({ erisTasks: [task(1)] });
    expect(seat().dataset.ring).toBe("working");
    expect(text(".eris-seat-line")).toBe("Eris is at work");
    // One agent, one piece: its name, and nothing to count.
    store.set({ helpers: [helper("h1")] });
    expect(text(".eris-seat-line")).toBe("Claude Code is at work");
    expect(seat().querySelector(".eris-seat-note")).toBeNull();
    // A batch of three, one ended: the names in the order the work was given, then the count.
    store.set({
      helpers: [
        helper("h3", { name: "Codex" }),
        helper("h2", { state: "done" }),
        helper("h1", { name: "Claude Code" }),
      ],
    });
    expect(text(".eris-seat-line")).toBe("Claude Code and Codex are at work");
    expect(text(".eris-seat-note")).toBe("1 of 3 done");
    expect(button().getAttribute("aria-label")).toBe(
      "Claude Code and Codex are at work · 1 of 3 done",
    );
    // The same sentence as the island's, whatever the desk holds.
    const now = islandNow("en", store.get(), []);
    expect([text(".eris-seat-line"), text(".eris-seat-note")]).toEqual([now.line, now.detail]);
    // More agents than it names are counted, and so are their pieces.
    store.set({
      helpers: ["A", "B", "C"].map((name) => helper(name, { name, batch: name })),
    });
    expect(text(".eris-seat-line")).toBe("3 agents are at work");
    expect(text(".eris-seat-note")).toBe("0 of 3 done");
  });

  it("says whose question waits, in the warning tone, before any work", () => {
    store.set({ erisTasks: [task(1)] });
    const asks = asksFor(store);
    asks.add(ask("approval:1", "Codex"));
    expect(seat().dataset.ring).toBe("asking");
    expect(text(".eris-seat-line")).toBe("Codex has a question");
    // Her own question names nobody; two are counted.
    asks.add(ask("approval:2"));
    expect(text(".eris-seat-line")).toBe("2 questions wait for you");
    asks.drop("approval:1");
    expect(text(".eris-seat-line")).toBe("1 question waits for you");
    // Answered, and the work ended: she is at work again, then rests.
    asks.drop("approval:2");
    expect(seat().dataset.ring).toBe("working");
    store.set({ erisTasks: [] });
    expect(seat().dataset.ring).toBe("rest");
    // The same question added twice is one question.
    asks.add(ask("approval:3"));
    asks.add(ask("approval:3"));
    expect(text(".eris-seat-line")).toBe("1 question waits for you");
  });

  it("follows the desk's language, Korean on screen", () => {
    store.set({ lang: "ko", helpers: [helper("h1", { name: "코덱스" })] });
    expect(text(".eris-seat-line")).toBe("코덱스 일하는 중");
    store.set({ helpers: [] });
    expect(text(".eris-seat-line")).toBe("Eris가 쉬고 있어요");
  });

  it("keeps an overlong name whole in its label, where the capsule cuts it short", () => {
    const name = "An agent with a very long name that no capsule could ever hold in one line";
    store.set({ helpers: [helper("h1", { name })] });
    expect(text(".eris-seat-line")).toBe(`${name} is at work`);
    expect(button().getAttribute("aria-label")).toBe(`${name} is at work`);
  });

  it("a press opens her task panel, and the seat says whether it is open", async () => {
    expect(button().getAttribute("aria-controls")).toBe("task-panel");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().title).toBe("taskPanelOpen");
    button().click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith("desk.eris.tasks", undefined));
    store.set({ taskPanel: true });
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(button().title).toBe("taskPanelClose");
    expect(seat().classList.contains("is-open")).toBe(true);
  });

  it("takes the focus back when her panel closes from inside it, while the seat shows", () => {
    const panel = document.createElement("aside");
    panel.id = "task-panel";
    const close = document.createElement("button");
    panel.append(close);
    root.append(panel);
    store.set({ taskPanel: true });
    close.focus();
    store.set({ taskPanel: false });
    expect(document.activeElement).toBe(button());
    // The focus elsewhere stays where it is.
    const other = document.createElement("button");
    root.append(other);
    store.set({ taskPanel: true });
    other.focus();
    store.set({ taskPanel: false });
    expect(document.activeElement).toBe(other);
    // With the rail in sight the panel's own button takes it, not the seat.
    edges = "one";
    store.set({ taskPanel: true });
    close.focus();
    store.set({ taskPanel: false });
    expect(document.activeElement).toBe(close);
  });

  it("says what she hears during her spoken turn, then how the work stands again", () => {
    store.set({ helpers: [helper("h3", { name: "Codex" }), helper("h2", { state: "done" })] });
    expect(text(".eris-seat-note")).toBe("1 of 2 done");
    const now = turnFor(store);
    now.set(turn({}));
    expect(seat().dataset.turn).toBe("listening");
    expect(text(".eris-seat-line")).toBe("erisListening");
    // The count is the standing's; during her turn the seat says the turn alone.
    expect(seat().querySelector(".eris-seat-note")).toBeNull();
    now.set(turn({ heard: "Find the contract Jamie sent last week" }));
    expect(text(".eris-seat-line")).toBe("Find the contract Jamie sent last week");
    expect(button().getAttribute("aria-label")).toBe("Find the contract Jamie sent last week");
    now.set(turn({ ring: "thinking", heard: "Find the contract Jamie sent last week" }));
    expect(seat().dataset.turn).toBe("thinking");
    now.set(turn({ ring: "thinking", progress: { text: "Looking in Mail" } }));
    expect(text(".eris-seat-line")).toBe("Looking in Mail");
    now.set(turn({ ring: "done", line: "Found it: the services agreement." }));
    expect(seat().dataset.turn).toBe("done");
    expect(text(".eris-seat-line")).toBe("Found it: the services agreement.");
    // The turn ended: the standing sentence, its count and its label come back.
    now.set(null);
    expect(seat().dataset.turn).toBeUndefined();
    expect(text(".eris-seat-line")).toBe("Codex is at work");
    expect(text(".eris-seat-note")).toBe("1 of 2 done");
    expect(button().getAttribute("aria-label")).toBe("Codex is at work · 1 of 2 done");
  });

  it("asks and fails in their own tone, beside a question that waits", () => {
    asksFor(store).add(ask("approval:1", "Codex"));
    turnFor(store).set(turn({ ring: "asking", line: "Which receipt, the taxi or the lunch?" }));
    expect(seat().dataset.turn).toBe("asking");
    expect(seat().dataset.ring).toBe("asking");
    expect(text(".eris-seat-line")).toBe("Which receipt, the taxi or the lunch?");
    turnFor(store).set(turn({ ring: "problem", line: "The connection dropped." }));
    expect(seat().dataset.turn).toBe("problem");
    turnFor(store).set(null);
    expect(text(".eris-seat-line")).toBe("Codex has a question");
  });

  it("says a turn in Korean and keeps an overlong one whole in its label", () => {
    store.set({ lang: "ko" });
    turnFor(store).set(turn({ heard: "Jamie가 지난주에 보낸 계약서 찾아 줘", lang: "ko" }));
    expect(text(".eris-seat-line")).toBe("Jamie가 지난주에 보낸 계약서 찾아 줘");
    const long = "가".repeat(139).concat("…");
    turnFor(store).set(turn({ ring: "speaking", line: long, lang: "ko" }));
    expect(text(".eris-seat-line")).toBe(long);
    expect(button().getAttribute("aria-label")).toBe(long);
  });

  it("a press during her turn still opens her task panel", async () => {
    turnFor(store).set(turn({ heard: "Tell Muse to keep it under a hundred words" }));
    button().click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith("desk.eris.tasks", undefined));
    expect(button().title).toBe("taskPanelOpen");
  });

  it("leaves nothing behind when the desk lets it go", () => {
    dispose();
    expect(root.querySelector(".eris-seat")).toBeNull();
    // A question or a turn that comes after draws nothing.
    asksFor(store).add(ask("approval:9"));
    turnFor(store).set(turn({ heard: "Hello" }));
    expect(root.querySelector(".eris-seat")).toBeNull();
    dispose = () => {};
  });
});
