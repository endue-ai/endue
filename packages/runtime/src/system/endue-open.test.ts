// @vitest-environment jsdom
// Where the shell's links open (ADR 0774): endue.ai's and endue.live's pages in the desk's Browser,
// with ⌘ (Ctrl off a Mac) in the system browser; an endue agent's conversation in its window on the
// desk, on that conversation; what the window cannot show in the Browser.
import { describe, expect, it } from "vitest";
import { sampleAgentId } from "../bridge/studio-fixtures";
import type { ShellCtx } from "../shell/context";
import { settle, testDesk } from "../surface/endue/test-desk";
import {
  agentConversationPage,
  agentHome,
  livePage,
  loadEndue,
  spaceConversationPage,
} from "./endue";
import { conversationAt, openPage, openTalk, outside } from "./endue-open";

/** The test desk on `platform`, its commands recorded; what the system browser opened. */
async function desk(platform: "mac" | "other" = "mac") {
  const { ctx, bridge, store, signIn } = testDesk();
  const ran: Array<[string, unknown]> = [];
  const commands = {
    run: async (command: string, args?: unknown) => void ran.push([command, args]),
  };
  Object.assign(ctx.runtime, { commands });
  Object.assign(ctx, { platform });
  signIn();
  await loadEndue(ctx);
  return { ctx: ctx as ShellCtx, store, ran, opened: () => bridge.fake.opened };
}

const MAC_CMD = { metaKey: true, ctrlKey: false };
const CTRL = { metaKey: false, ctrlKey: true };
const PLAIN = { metaKey: false, ctrlKey: false };
const BROWSER = (url: string) => [
  ["desk.apps.open", { app: "endue.browser" }],
  ["endue.browser.go", { url }],
];

describe("where the shell's links open (ADR 0774)", () => {
  it("takes ⌘ on a Mac and Ctrl elsewhere as the system browser", () => {
    expect(outside({ platform: "mac" }, MAC_CMD)).toBe(true);
    expect(outside({ platform: "mac" }, CTRL)).toBe(false);
    expect(outside({ platform: "other" }, CTRL)).toBe(true);
    expect(outside({ platform: "other" }, MAC_CMD)).toBe(false);
    expect(outside({ platform: "mac" }, PLAIN)).toBe(false);
    expect(outside({ platform: "mac" }, undefined)).toBe(false);
  });

  it("shows a page in the desk's Browser, and in the system browser with ⌘", async () => {
    const studio = `${agentHome("ag_miso")}/studio/skills`;
    const plain = await desk();
    await openPage(plain.ctx, studio, PLAIN);
    expect(plain.ran).toEqual(BROWSER(studio));
    expect(plain.opened()).toEqual([]);

    const held = await desk();
    await openPage(held.ctx, studio, MAC_CMD);
    expect(held.ran).toEqual([]);
    expect(held.opened()).toEqual([studio]);
  });

  it("shows an agent's page on endue.live in the Browser too, and nothing else", async () => {
    const { ctx, ran, opened } = await desk("other");
    await openPage(ctx, livePage("miso"));
    expect(ran).toEqual(BROWSER("https://endue.live/@miso"));
    await expect(openPage(ctx, "https://endue.live.example/x")).rejects.toThrow(/endue.live/);
    expect(opened()).toEqual([]);
  });

  it("reads the agent and the conversation an agent's conversation page names", () => {
    const page = agentConversationPage("ag_1", "cv/2");
    expect(conversationAt(page)).toEqual({ agent: "ag_1", conversation: "cv/2" });
    expect(conversationAt(spaceConversationPage("sp_1"))).toBeUndefined();
    expect(conversationAt(agentHome("ag_1"))).toBeUndefined();
    expect(conversationAt("https://endue.ai.example/agents/a/conversations/b")).toBeUndefined();
    expect(conversationAt("https://endue.ai/agents/%E0%A4%A/conversations/b")).toBeUndefined();
    expect(conversationAt(undefined)).toBeUndefined();
  });

  it("opens an agent's conversation in its window on the desk, on that conversation", async () => {
    const { ctx, store, ran, opened } = await desk();
    const agent = sampleAgentId(1);
    store.set((s) => ({ endue: { ...s.endue, flipped: [`endue-agent:${agent}`] } }));
    openTalk(ctx, { url: agentConversationPage(agent, "cv_9") }, PLAIN);
    expect(store.get().focused).toBe(`endue-agent:${agent}`);
    expect(store.get().endue.asked).toEqual({ [agent]: "cv_9" });
    // On its Home, where the conversation is, not its Studio.
    expect(store.get().endue.flipped).toEqual([]);
    await settle();
    expect([ran, opened()]).toEqual([[], []]);
  });

  it("opens the agent's window as it opens when no conversation is named", async () => {
    const { ctx, store } = await desk();
    const agent = sampleAgentId(2);
    openTalk(ctx, { agent });
    expect(store.get().focused).toBe(`endue-agent:${agent}`);
    expect(store.get().endue.asked).toEqual({});
  });

  it("opens the conversation's page on endue.ai with ⌘ instead", async () => {
    const { ctx, store, ran, opened } = await desk();
    const page = agentConversationPage(sampleAgentId(1), "cv_9");
    openTalk(ctx, { url: page, agent: sampleAgentId(1) }, MAC_CMD);
    await settle();
    expect(store.get().focused).not.toBe(`endue-agent:${sampleAgentId(1)}`);
    expect(ran).toEqual([]);
    expect(opened()).toEqual([page]);
  });

  it("shows in the Browser what no window of the desk shows: a space's, an agent not listed", async () => {
    const { ctx, store, ran } = await desk();
    const space = spaceConversationPage("sp_1");
    openTalk(ctx, { url: space, agent: sampleAgentId(1) });
    await settle();
    const stranger = agentConversationPage("ag_not_mine", "cv_1");
    openTalk(ctx, { url: stranger });
    await settle();
    expect(ran).toEqual([...BROWSER(space), ...BROWSER(stranger)]);
    expect(store.get().endue.asked).toEqual({});
  });
});
