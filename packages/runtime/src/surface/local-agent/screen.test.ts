// @vitest-environment jsdom
import type { LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localAgentsStub } from "../../bridge/local-agents";
import { Settings } from "../../settings";
import type { ShellCtx } from "../../shell/context";
import { emptyState, Store } from "../../shell/state";
import { loadLocalAgents, watchLocalAgents } from "../../system/local-agents";
import { localAgentBody } from "./screen";

const EPOCH = Date.parse("2026-11-05T10:00:00Z");
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

async function mount(
  agent: "claude" | "codex" = "claude",
  configure?: (local: ReturnType<typeof localAgentsStub>) => void,
) {
  const store = new Store(emptyState("en"));
  const local = localAgentsStub({ epoch: EPOCH, stepMs: 0 });
  configure?.(local);
  const settings = new Settings();
  const ctx = {
    runtime: { settings, preferences: settings, notify: vi.fn() },
    store,
    bridge: { localAgents: local },
    wall: () => EPOCH,
    platform: "mac",
  } as unknown as ShellCtx;
  await loadLocalAgents(ctx);
  cleanups.push(watchLocalAgents(ctx));
  const view = localAgentBody(ctx, agent);
  document.body.append(view.el);
  cleanups.push(() => view.off?.());
  await settle();
  return { store, local, el: view.el };
}

const workspace = (el: HTMLElement) => el.querySelector("desk-agent-session")!.shadowRoot!;
const titles = (el: HTMLElement) =>
  [...workspace(el).querySelectorAll(".row-title")].map((t) => t.textContent);
const click = (el: HTMLElement, selector: string) => {
  const target = el.querySelector<HTMLElement>(selector);
  if (!target) throw new Error(`Missing ${selector}`);
  target.click();
};

describe("a local agent's screen", () => {
  it("shows who the agent is and its sessions from its files, the newest first", async () => {
    const { el } = await mount();
    expect(el.querySelector(".agent-name")?.textContent).toBe("Claude Code");
    expect(el.querySelector(".agent-meta")?.textContent).toBe(
      "Anthropic · v2.4.1 · /usr/local/bin/claude",
    );
    expect([...el.querySelectorAll(".local-tabs .segment")].map((t) => t.textContent)).toEqual([
      "Sessions 4",
      "Archive 2",
      "In endue 0",
    ]);
    expect(titles(el)).toEqual([
      "Fix the flaky upload test",
      "Add dark mode to the settings page",
      "Explain the sync engine",
      "Write the release notes for 1.4",
    ]);
    expect(workspace(el).querySelector(".row-meta")?.textContent).toMatch(/12 min/);
    expect(workspace(el).querySelector(".workspace")?.getAttribute("title")).toMatch(
      /work\/atlas$/,
    );
  });

  it("switches to the archive and finds sessions by their words", async () => {
    const { el } = await mount();
    click(el, '[data-tab="archive"]');
    await settle();
    expect(titles(el)).toEqual(["Spike: drag and drop on the board", "Old CI migration"]);
    const search = workspace(el).querySelector<HTMLInputElement>("input[type=search]");
    if (!search) throw new Error("no search");
    search.value = "ci";
    search.dispatchEvent(new Event("input"));
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(titles(el)).toEqual(["Old CI migration"]);
  });

  it("imports sessions into endue and shows them in the local tab", async () => {
    const { el, local } = await mount();
    const imported = vi.spyOn(local, "import");
    click(el, '[data-import="local"]');
    await settle();
    expect(imported).toHaveBeenCalledWith("claude", "local");
    expect(el.querySelector(".local-notice")?.textContent).toBe(
      "Imported 4 into endue · 0 already up to date",
    );
    click(el, '[data-import="archive"]');
    await settle();
    expect(imported).toHaveBeenLastCalledWith("claude", "archive");
    expect(el.querySelector('[data-tab="desk"]')?.textContent).toBe("In endue 6");
    click(el, '[data-tab="desk"]');
    await settle();
    expect(titles(el)).toHaveLength(6);
  });

  it("says what could not be read or done in place, and goes on once it works", async () => {
    const { el, local } = await mount();
    const gone = Object.assign(new Error("agents.sessions: io_error: no"), { code: "io_error" });
    const said = (at: string) => workspace(el).host.querySelector<HTMLElement>(`[slot="${at}"]`);
    // The list keeps the sessions it had.
    vi.spyOn(local, "sessions").mockRejectedValueOnce(gone);
    click(el, '[data-tab="local"]');
    click(el, '[data-tab="archive"]');
    await settle();
    expect(said("list-trouble")?.querySelector(".desk-error-title")?.textContent).toBe(
      "The sessions could not be read. The system reported a read or write error. Check that the folder and its disk are there, then try again.",
    );
    said("list-trouble")?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
    await settle();
    expect(said("list-trouble")?.hidden).toBe(true);
    click(el, '[data-tab="local"]');
    await settle();
    vi.spyOn(local, "transcript").mockRejectedValueOnce(gone);
    workspace(el).querySelector<HTMLButtonElement>("[data-session-key]")?.click();
    await settle();
    expect(said("trouble")?.textContent).toContain("The conversation could not be read.");
    expect(workspace(el).querySelector(".read-note")?.textContent).toBe("");
    vi.spyOn(local, "import").mockRejectedValueOnce(gone);
    click(el, '[data-import="local"]');
    await settle();
    expect(el.querySelector<HTMLElement>(".local-notice")?.hidden).toBe(true);
    const failed = el.querySelector(".local-view > [role=alert]");
    expect(failed?.textContent).toContain("The sessions were not imported.");
    failed?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
    await settle();
    expect(el.querySelector(".local-view > [role=alert]:not([hidden])")).toBeNull();
    expect(el.querySelector(".local-notice")?.textContent).toContain("Imported 4");
  });

  it("reads the session picked and continues it with a work request", async () => {
    const { el, local, store } = await mount();
    const ask = vi.spyOn(local, "ask");
    workspace(el).querySelector<HTMLButtonElement>("[data-session-key]")!.click();
    await settle();
    expect(workspace(el).querySelector("h2")?.textContent).toBe("Fix the flaky upload test");
    expect(
      [...workspace(el).querySelectorAll("[data-turn]")].map((w) => w.getAttribute("data-role")),
    ).toEqual(["user", "tool", "assistant"]);
    expect(workspace(el).querySelector(".tool-line strong")?.textContent).toBe("Bash");
    const prompt = el.querySelector<HTMLTextAreaElement>(".local-prompt");
    if (!prompt) throw new Error("no prompt");
    prompt.value = "Now fix it";
    prompt.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true }));
    await settle();
    const session = local.fixture.sessions[0];
    expect(ask).toHaveBeenCalledWith({
      agent: "claude",
      prompt: "Now fix it",
      access: "read-only",
      sessionId: session?.id,
    });
    expect(prompt.value).toBe("");
    expect(store.get().localRuns[0]).toMatchObject({ state: "done", sessionId: session?.id });
    expect(el.querySelector(".local-run")?.getAttribute("data-state")).toBe("done");
    click(el, ".local-new");
    expect(workspace(el).querySelector("h2")?.textContent).toBe("Choose a session");
    expect(el.querySelector(".local-folder")).not.toBeNull();
    prompt.value = "Start over";
    el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(ask).toHaveBeenLastCalledWith({
      agent: "claude",
      prompt: "Start over",
      access: "read-only",
      cwd: "~",
    });
  });

  it("attaches images and resends a busy chat in a new session with the same request", async () => {
    const { el, local } = await mount("codex", (stub) => {
      stub.pickImages = async () => ["/tmp/screen one.png", "/tmp/screen two.png"];
    });
    const session = local.fixture.sessions.find((s) => s.agent === "codex");
    if (!session) throw new Error("no Codex fixture");
    const ask = vi.spyOn(local, "ask").mockResolvedValueOnce({
      agent: "codex",
      runId: "run-busy",
      caller: "desk",
      prompt: "Use the screenshot",
      cwd: session.cwd ?? "",
      sessionId: session.id,
      access: "read-only",
      state: "failed",
      startedAt: session.updatedAt,
      endedAt: session.updatedAt,
      text: "",
      tools: 0,
      sessionBusy: true,
    });
    workspace(el).querySelector<HTMLButtonElement>("[data-session-key]")?.click();
    await settle();
    click(el, '[aria-label="Attach images"]');
    await settle();
    expect(el.querySelectorAll(".local-attachments button")).toHaveLength(2);
    click(el, '[aria-label="Remove screen two.png"]');
    const prompt = el.querySelector<HTMLTextAreaElement>(".local-prompt");
    if (!prompt) throw new Error("no composer");
    prompt.value = "Use the screenshot";
    el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    const request = {
      agent: "codex",
      prompt: "Use the screenshot",
      sessionId: session.id,
      access: "read-only",
      images: ["/tmp/screen one.png"],
    };
    expect(ask).toHaveBeenLastCalledWith(request);
    expect(el.querySelector(".local-run-recovery")?.textContent).toMatch(/open in another Codex/);
    click(el, ".local-run-recovery button");
    await settle();
    expect(ask).toHaveBeenLastCalledWith({ ...request, fork: true });
    expect(workspace(el).querySelector("h2")?.textContent).toBe("Use the screenshot");
  });

  it("hands a new session work in a folder, with changes allowed when the person says so", async () => {
    const { el, local } = await mount("codex");
    const ask = vi.spyOn(local, "ask");
    click(el, '[data-access="agent"]');
    const folder = el.querySelector<HTMLInputElement>(".local-folder");
    const prompt = el.querySelector<HTMLTextAreaElement>(".local-prompt");
    if (!folder || !prompt) throw new Error("no composer");
    folder.value = "~/work/lumen";
    prompt.value = "Rename the loader";
    el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(ask).toHaveBeenCalledWith({
      agent: "codex",
      prompt: "Rename the loader",
      access: "agent",
      cwd: "~/work/lumen",
    });
    expect(el.querySelector(".local-composer-hint")?.textContent).toMatch(/change files/);
  });

  it("shows the new run before history is indexed and resumes its assigned session", async () => {
    const { el, local } = await mount();
    const ask = vi.spyOn(local, "ask");
    const input = el.querySelector<HTMLTextAreaElement>(".local-prompt")!;
    const submit = (text: string) => {
      input.value = text;
      el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    };
    click(el, '[data-access="agent"]');
    submit("Review the outline");
    await vi.waitFor(() => expect(local.fixture.runs[0]?.state).toBe("done"));
    const run = local.fixture.runs[0]!;
    const root = workspace(el);
    expect(root.querySelector("h2")?.textContent).toBe("Review the outline");
    expect(root.querySelector("desk-markdown")?.shadowRoot?.textContent).toContain(run.text);
    expect(
      [...root.querySelectorAll("[data-turn]")].map((el) => el.getAttribute("data-role")),
    ).toEqual(["user", "tool", "assistant"]);
    submit("Continue the outline");
    expect(ask).toHaveBeenLastCalledWith({
      agent: "claude",
      sessionId: run.sessionId,
      prompt: "Continue the outline",
      access: "agent",
    });
  });

  it("keeps a later selection and its draft when a new run starts late", async () => {
    const { el, local } = await mount();
    const ask = local.ask.bind(local);
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(local, "ask").mockImplementationOnce(async (args) => {
      await wait;
      return ask(args);
    });
    const input = el.querySelector<HTMLTextAreaElement>(".local-prompt")!;
    input.value = "First request";
    el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    const session = local.fixture.sessions[0]!;
    workspace(el).querySelector<HTMLButtonElement>(`[data-native-id="${session.id}"]`)!.click();
    input.value = "Draft for the selected session";
    release();
    await vi.waitFor(() => expect(local.fixture.runs[0]?.state).toBe("done"));
    expect(workspace(el).querySelector("h2")?.textContent).toBe(session.title);
    expect(input.value).toBe("Draft for the selected session");
  });

  it("reads an agent it found no program for, and asks it nothing", async () => {
    const { el, store } = await mount();
    store.set((s) => ({
      localAgents: s.localAgents.map((a) => (a.id === "claude" ? { ...a, program: undefined } : a)),
    }));
    expect(el.querySelector(".agent-meta")?.textContent).toMatch(/reads its sessions only/);
    expect(el.querySelector<HTMLButtonElement>(".local-send")?.disabled).toBe(true);
    expect(titles(el)).toHaveLength(4);
  });
});

it("loads older turns without losing the selection or replacing it with a stale result", async () => {
  const { el, local } = await mount();
  const reader = el.querySelector("desk-agent-session");
  expect(reader?.shadowRoot, "the endue screen uses the session reader").toBeTruthy();
  const root = reader!.shadowRoot!;
  const [one, two] = local.fixture.sessions;
  if (!one || !two) throw Error("two sessions required");
  const fn = vi.spyOn(local, "transcript");
  const many = Array.from({ length: 245 }, (_, i) => ({
    role: "user" as const,
    text: `Outline ${i}`,
  }));
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  fn.mockImplementation(async (_agent, id, limit = 200) => {
    if (id === one.id && limit > 200) await pending;
    return {
      session: id === one.id ? one : two,
      messages: id === one.id ? many.slice(-limit) : [{ role: "user", text: "Different notebook" }],
      truncated: id === one.id && limit < many.length,
    };
  });
  const select = (id: string) =>
    root.querySelector<HTMLButtonElement>(`[data-native-id="${id}"]`)!.click();
  select(one.id);
  await settle();
  expect(root.querySelector('[role="log"]')?.textContent).toContain("Outline 45");
  root.querySelector<HTMLButtonElement>("[data-older]")!.click();
  select(two.id);
  await settle();
  release();
  await settle();
  expect(root.querySelector('[role="log"]')?.textContent).toContain("Different notebook");
  expect(root.querySelector('[role="log"]')?.textContent).not.toContain("Outline 0");
  select(one.id);
  await settle();
  root.querySelector<HTMLButtonElement>("[data-older]")!.click();
  await settle();
  expect(root.querySelector('[role="log"]')?.textContent).toContain("Outline 0");
  expect(root.querySelectorAll("[data-turn]")).toHaveLength(245);
});

it("stops at an exhausted imported copy and the native transcript cap", async () => {
  const { el, local } = await mount();
  const s = local.fixture.sessions[0];
  if (!s) throw Error("Missing test session");
  click(el, '[data-import="local"]');
  await settle();
  click(el, '[data-tab="desk"]');
  await settle();
  const stub = vi
    .spyOn(local, "transcript")
    .mockImplementation(async (_agent, _id, limit = 200) => ({
      session: s,
      messages: Array.from({ length: Math.min(200, limit) }, (_, i) => ({
        role: "user",
        text: String(i),
      })),
      truncated: true,
    }));
  const root = workspace(el);
  const select = () => root.querySelector<HTMLButtonElement>("[data-session-key]")?.click();
  const more = () => root.querySelector<HTMLButtonElement>("[data-older]")?.click();
  select();
  await settle();
  more();
  await settle();
  expect(root.querySelector("[data-older]")).toBeNull();
  expect(root.textContent).toContain("Earlier history is unavailable.");
  stub.mockImplementation(async (_agent, _id, limit = 200) => ({
    session: s,
    messages: Array.from({ length: limit }, (_, i) => ({
      role: "user",
      text: String(1000 - limit + i),
    })),
    truncated: true,
  }));
  click(el, '[data-tab="local"]');
  await settle();
  select();
  await settle();
  for (let i = 0; i < 4; i++) {
    more();
    await settle();
  }
  expect(stub.mock.calls.map((args) => args[2]).slice(-5)).toEqual([200, 400, 600, 800, 1000]);
  expect(root.querySelector("[data-older]")).toBeNull();
  expect(root.querySelectorAll("[data-turn]")).toHaveLength(1000);
});

it("draws once for a step of a run, which the desk's state takes too", async () => {
  const store = new Store(emptyState("en"));
  const local = localAgentsStub({ epoch: EPOCH, stepMs: 0 });
  const heard: Parameters<typeof local.onEvent>[0][] = [];
  vi.spyOn(local, "onEvent").mockImplementation((listener) => {
    heard.push(listener);
    return () => undefined;
  });
  const settings = new Settings();
  const ctx = {
    runtime: { settings, preferences: settings, notify: vi.fn() },
    store,
    bridge: { localAgents: local },
    wall: () => EPOCH,
    platform: "mac",
  } as unknown as ShellCtx;
  await loadLocalAgents(ctx);
  cleanups.push(watchLocalAgents(ctx));
  const run: LocalAgentRun = {
    runId: "r1",
    agent: "claude",
    caller: "desk",
    prompt: "Review the outline",
    access: "read-only",
    cwd: "/work/atlas",
    startedAt: new Date(EPOCH).toISOString(),
    state: "running",
    text: "",
    tools: 0,
  };
  store.set({ localRuns: [run] });
  const view = localAgentBody(ctx, "claude");
  document.body.append(view.el);
  cleanups.push(() => view.off?.());
  await settle();
  const reader = view.el.querySelector("desk-agent-session");
  if (!reader) throw new Error("no reader");
  const draws = vi.spyOn(reader, "view", "set");
  const data = { runId: "r1", agent: "claude" as const, kind: "text" as const, text: "Two parts." };
  for (const listener of heard) listener({ kind: "run", data });
  await settle();
  expect(store.get().localRuns[0]?.text).toBe("Two parts.");
  expect(draws).toHaveBeenCalledTimes(1);
});
