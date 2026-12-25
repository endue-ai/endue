// @vitest-environment jsdom
// Settings › Brain (ADR 0712): who answers now, the roles, the connections and the found
// servers, a key sent once and never shown, a connection off this computer asked about first, the
// desk's order always after the person's, and the way back.
import { type BrainConnectionInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { mountBrainSettings } from "./brain";

// Put together, so a secret scanner reads no key in the source.
const KEY = ["sk-or-v1", "0123456789abcdef0123"].join("-");

function mount(settings: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { ...settings };
  const connections: BrainConnectionInfo[] = [
    {
      id: "lab",
      kind: "openai-compatible",
      name: "LM Studio",
      url: "http://127.0.0.1:1234/v1",
      model: "qwen3-30b-a3b",
      window: 32768,
      hasKey: false,
      onThisComputer: true,
    },
    {
      id: "router",
      kind: "openai-compatible",
      name: "OpenRouter",
      url: "https://openrouter.ai/api/v1",
      model: "qwen/qwen3-235b-a22b",
      hasKey: true,
      onThisComputer: false,
    },
  ];
  const stub = browserStub({
    "brain.status": () => ({
      mode: "local",
      model: "qwen3-30b-a3b",
      brain: "custom",
      connection: "lab",
    }),
    "brain.connections.list": () => ({
      connections,
      found: [{ name: "Ollama", url: "http://127.0.0.1:11434/v1", models: ["qwen3:14b"] }],
    }),
    "brain.connections.set": ({ connection, key }) => {
      const info = { ...connection, hasKey: Boolean(key), onThisComputer: false };
      connections.push(info);
      return { connection: info };
    },
    "brain.connections.check": () => ({
      ok: true,
      ms: 812,
      models: ["qwen/qwen3-235b-a22b"],
      listed: true,
      tools: true,
    }),
    "brain.connections.delete": () => ({}),
    "brain.revert": () => ({ reverted: true, keys: ["work"] }),
    "settings.get": ({ key }) => ({ value: values[key] }),
    "settings.set": ({ key, value }) => {
      values[key] = value;
      return {};
    },
  });
  const section = mountBrainSettings({ bridge: new BridgeClient(stub), language: "en" });
  document.body.append(section.el);
  return { section, stub, values };
}

const one = <T extends Element>(root: ParentNode, selector: string) => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("Settings, Brain", () => {
  it("lists the connections, the servers found and who answers now", async () => {
    const { section } = mount({ "brain.use": "connection:lab" });
    await section.ready;
    expect(one(section.el, "[data-brain-now]").textContent).toContain(
      "Eris thinks with LM Studio.",
    );
    const lab = one(section.el, '[data-brain-connection="lab"]').textContent;
    expect(lab).toContain("On this computer · http://127.0.0.1:1234/v1");
    expect(lab).toContain("qwen3-30b-a3b · 32768 tokens");
    const router = one(section.el, '[data-brain-connection="router"]').textContent;
    expect(router).toContain("Off this computer");
    expect(router).toContain("key in the keychain");
    expect(one(section.el, "[data-brain-found]").textContent).toContain(
      "Found Ollama at http://127.0.0.1:11434/v1, 1 models",
    );
    const talk = one<HTMLSelectElement>(section.el, '[data-brain-role="talk"]');
    expect(talk.value).toBe("connection:lab");
  });

  it("adds a connection with its key once and never shows it", async () => {
    const { section, stub } = mount();
    await section.ready;
    const form = one<HTMLFormElement>(section.el, "[data-brain-add]");
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const preset = form.elements.namedItem("preset") as HTMLSelectElement;
    preset.value = "openrouter";
    preset.dispatchEvent(new Event("change"));
    expect(field("url").value).toBe("https://openrouter.ai/api/v1");
    expect(field("key").type).toBe("password");
    field("name").value = "Router two";
    field("key").value = KEY;
    field("model").value = "qwen/qwen3-235b-a22b";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(field("key").value).toBe("");
    await section.idle();
    const set = stub.calls.find((c) => c.method === "brain.connections.set");
    expect(set?.params).toMatchObject({
      key: KEY,
      connection: { id: "router-two", name: "Router two", kind: "openai-compatible" },
    });
    expect(stub.calls.some((c) => c.method === "brain.connections.check")).toBe(true);
    expect(section.el.innerHTML).not.toContain("0123456789abcdef");
    expect(one(section.el, '[data-brain-connection="router-two"]').textContent).toContain(
      "Answered in 812 ms · calls tools",
    );
  });

  it("asks before a connection off this computer takes a role", async () => {
    const { section, values } = mount();
    await section.ready;
    const work = one<HTMLSelectElement>(section.el, '[data-brain-role="work"]');
    work.value = "connection:router";
    work.dispatchEvent(new Event("change"));
    const ask = one(section.el, '[data-brain-asking="work"]');
    expect(ask.textContent).toContain("goes to OpenRouter, and your key pays for it");
    expect(values["brain.work"]).toBeUndefined();
    const use = [...ask.querySelectorAll("button")].find((b) => b.textContent === "Use OpenRouter");
    use?.click();
    await section.idle();
    expect(values["brain.work"]).toBe("connection:router");
    expect(one(section.el, "[data-brain-said]").textContent).toContain("Work is now OpenRouter.");

    // A connection on this computer is set at once.
    const again = one<HTMLSelectElement>(section.el, '[data-brain-role="work"]');
    again.value = "connection:lab";
    again.dispatchEvent(new Event("change"));
    await section.idle();
    expect(values["brain.work"]).toBe("connection:lab");
  });

  it("keeps the desk's order after the person's fallback", async () => {
    const { section, values } = mount({ "brain.fallback": ["connection:lab"] });
    await section.ready;
    expect(one(section.el, '[data-brain-fallback="connection:lab"]').textContent).toContain(
      "LM Studio",
    );
    expect(one(section.el, "[data-brain-always]").textContent).toBe(
      "Tried in this order, then always: endue AI, Codex, Claude Code, Local (Ollama).",
    );
    const add = one<HTMLSelectElement>(section.el, "[data-brain-fallback-add]");
    add.value = "claude";
    add.dispatchEvent(new Event("change"));
    await section.idle();
    expect(values["brain.fallback"]).toEqual(["connection:lab", "claude"]);
    one<HTMLButtonElement>(section.el, '[data-brain-fallback="connection:lab"]').click();
    await section.idle();
    expect(values["brain.fallback"]).toEqual(["claude"]);
    // Only on this computer: the desk's order is the local brain alone.
    one<HTMLInputElement>(section.el, "[data-brain-local-only]").click();
    await section.idle();
    expect(values["brain.local-only"]).toBe(true);
    expect(one(section.el, "[data-brain-always]").textContent).toBe(
      "Tried in this order, then always: Local (Ollama).",
    );
  });

  it("lets quick decisions be asked of endue AI while another brain answers", async () => {
    const { section, values } = mount({ "brain.use": "local" });
    await section.ready;
    const quick = one<HTMLInputElement>(section.el, "[data-brain-endue-decisions]");
    expect(quick.checked).toBe(false);
    expect(quick.disabled).toBe(false);
    quick.click();
    await section.idle();
    expect(values["brain.endue-decisions"]).toBe(true);
    expect(one<HTMLInputElement>(section.el, "[data-brain-endue-decisions]").checked).toBe(true);
    // Only on this computer wins: the switch shows off and cannot be pressed.
    one<HTMLInputElement>(section.el, "[data-brain-local-only]").click();
    await section.idle();
    const held = one<HTMLInputElement>(section.el, "[data-brain-endue-decisions]");
    expect(held.disabled).toBe(true);
    expect(held.checked).toBe(false);
    expect(values["brain.endue-decisions"]).toBe(true);
  });

  it("puts the previous setting back", async () => {
    const { section, stub } = mount();
    await section.ready;
    const talk = one<HTMLSelectElement>(section.el, '[data-brain-role="talk"]');
    talk.value = "claude";
    talk.dispatchEvent(new Event("change"));
    await section.idle();
    one<HTMLButtonElement>(section.el, "[data-brain-undo]").click();
    await section.idle();
    expect(stub.calls.filter((c) => c.method === "brain.revert")).toHaveLength(1);
    expect(one(section.el, "[data-brain-said]").textContent).toBe("Put back: work.");
    one<HTMLButtonElement>(section.el, "[data-brain-back]").click();
    await section.idle();
    expect(stub.calls.filter((c) => c.method === "brain.revert")).toHaveLength(2);
  });
});
