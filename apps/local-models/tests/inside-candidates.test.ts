// @vitest-environment jsdom
// The likeliest tokens of each step, beside the output, only when the person turned the setting on
// and the server answers with token probabilities. Off, the request asks for none.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { choicesOf } from "../ui/inside/source.js";
import { createInside } from "../ui/inside/view.js";
import { capsFor, frameQueue } from "./inside-harness.js";
import { type Mounted, manifest, mountLive } from "./live-harness.js";

const QUESTION = "What is a transformer?";
const page = { hidden: () => false, onChange: () => () => {} };
const mounts: Mounted[] = [];
const closers: (() => void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) close();
  document.body.replaceChildren();
  for (const m of mounts.splice(0)) await m.close();
});

/** An answer from `server` with the setting `on`: what stood at the output after each token, and the chat requests. */
async function answer(server: "llama" | "ollama", on: boolean) {
  const mounted = await mountLive({ servers: [server] });
  mounts.push(mounted);
  const { app, clock, fake, live } = mounted;
  const kind = server === "llama" ? "openai" : "ollama";
  const key = choicesOf(app.S.get()).find((c) => c.server?.kind === kind)?.key;
  if (!key) throw new Error("no model");
  app.choose(key);
  app.S.set({ candidates: on });
  const frames = frameQueue();
  const inside = createInside(Object.assign(app, { live }), {
    caps: capsFor("gl").caps,
    clock,
    frame: frames.frame,
    page,
  });
  closers.push(inside.close);
  document.body.append(inside.el);
  await inside.open(key);
  const seen: { tokens: string[]; shares: string[]; newest: string }[] = [];
  app.S.onSignal("token", () => {
    clock.advance(50);
    frames.run();
    const items = [...inside.el.querySelectorAll(".lm-in-candidate")];
    seen.push({
      tokens: items.map((i) => i.querySelector(".lm-in-token")?.textContent ?? ""),
      shares: items.map((i) => i.querySelector(".lm-in-share")?.textContent ?? ""),
      newest: inside.el.querySelector(".lm-in-newest")?.textContent ?? "",
    });
  });
  const before = fake.requests.length;
  await app.send(QUESTION);
  const chats = fake.requests
    .slice(before)
    .filter((r) => /\/(v1\/chat\/completions|api\/chat)$/.test(r.path))
    .map((r) => r.body);
  return { seen, chats, inside };
}

describe("the candidates of each step", () => {
  it("candidates appear only with the setting on and a server that returns them", async () => {
    expect(manifest().contributes.settings["endue.local-models.inside-candidates"]).toMatchObject({
      kind: "boolean",
      default: false,
    });

    // On, from a server that returns them: the five likeliest of every step, each with its share.
    const on = await answer("llama", true);
    expect(on.chats).toHaveLength(1);
    expect(on.chats[0]).toMatchObject({ logprobs: true, top_logprobs: 5 });
    expect(on.seen.length).toBeGreaterThan(5);
    for (const step of on.seen) {
      expect(step.tokens).toHaveLength(5);
      expect(step.shares).toEqual(["62%", "17%", "10%", "6%", "5%"]);
      // The chosen token is the likeliest one; a candidate shows its line breaks as \n.
      expect(
        JSON.stringify(step.newest)
          .slice(1, -1)
          .endsWith(step.tokens[0] ?? "?"),
      ).toBe(true);
    }

    // Off: the request asks for no probabilities, and the output shows the chosen token alone.
    const off = await answer("llama", false);
    expect(off.chats).toHaveLength(1);
    expect(off.chats[0]).not.toHaveProperty("logprobs");
    expect(off.chats[0]).not.toHaveProperty("top_logprobs");
    expect(off.seen.length).toBeGreaterThan(5);
    expect(off.seen.every((s) => s.tokens.length === 0 && s.newest.length > 0)).toBe(true);
    expect(off.inside.el.querySelector<HTMLElement>(".lm-in-candidates")?.hidden).toBe(true);

    // On, from a server that returns none (the made-up Ollama): the chosen token alone.
    const none = await answer("ollama", true);
    expect(none.seen.length).toBeGreaterThan(5);
    expect(none.seen.every((s) => s.tokens.length === 0 && s.newest.length > 0)).toBe(true);
  });
});
