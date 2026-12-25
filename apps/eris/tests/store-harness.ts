// The Eris page with its tabs and its Conversations window over the fake core (fake-core.ts).
import { readFileSync } from "node:fs";
import { vi } from "vitest";
import { mountConversations } from "../ui/conversations.js";
import { mountTabs } from "../ui/tabs.js";
import { type CoreOptions, fakeCore, NOW } from "./fake-core";
import "./english";

export { type Kept, NOW } from "./fake-core";

/** The Eris page with its tabs and its Conversations window over a fake core. */
export function mountWindow(options: CoreOptions = {}) {
  const doc = document;
  doc.documentElement.innerHTML = readFileSync("apps/eris/ui/index.html", "utf8");
  const core = fakeCore(options);
  const commands = { run: vi.fn(async () => undefined), on: vi.fn() };
  const settings = {
    get: async (key: string) =>
      ((await core.bridge.call("settings.get", { key })) as { value?: unknown }).value,
    onChange: () => () => {},
  };
  const view = mountConversations({
    doc,
    bridge: core.bridge,
    commands,
    settings,
    now: () => NOW,
  });
  const tabs = mountTabs(doc, (name: string) => {
    if (name === "conversations") void view.show();
  });
  const settle = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
    await new Promise((done) => setTimeout(done, 0));
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const found = doc.querySelector<T>(selector);
    if (!found) throw new Error(`Missing ${selector}`);
    return found;
  };
  const press = async (selector: string) => {
    el<HTMLButtonElement>(selector).click();
    await settle();
  };
  /** The listed conversations' titles, in order. */
  const rows = () =>
    [...doc.querySelectorAll("#list [data-conversation] .desk-list-title")].map(
      (title) => title.textContent,
    );
  const row = (id: string) => el(`#list [data-conversation="${id}"]`);
  const open = async (id: string) => {
    row(id).querySelector<HTMLButtonElement>("button")?.click();
    await settle();
  };
  const search = async (text: string) => {
    const find = el<HTMLInputElement>("#find");
    find.value = text;
    find.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((done) => setTimeout(done, 300));
    await settle();
  };
  const conversations = async () => {
    await press("#tab-conversations");
  };
  return {
    doc,
    core,
    commands,
    view,
    tabs,
    settle,
    el,
    press,
    rows,
    row,
    open,
    search,
    conversations,
  };
}
