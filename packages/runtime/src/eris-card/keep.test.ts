// @vitest-environment jsdom
// Keeping her card (ADR 0637, ADR 0875): asked in words ("keep it"), desk.eris.card.keep saves the
// answer on screen (or the last card) as a universal view, or a page of one section per part, and
// opens it with a notice and Undo.
import { describe, expect, it } from "vitest";
import universal from "../../../../specs/view/v0/universal.schema.json";
import { mountSaid } from "../eris/said";
import { answerHub } from "../eris-answer/hub";
import { specSchemas, UNIVERSAL } from "../propose/specs";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { CARD, KEEP, mountErisCard, REMOVE } from "./commands";

type Run = (args?: unknown, from?: unknown) => unknown;
const PAGE = `${universal.$id}#/$defs/UniversalPage`;
const VIEWS = { permission: "view:manage" };

function desk() {
  document.body.replaceChildren();
  const commands = new Map<string, Run>();
  const ran: Array<[string, unknown]> = [];
  const calls: Array<[string, Record<string, unknown>]> = [];
  let now = Date.parse("2026-12-12T10:00:00Z");
  const ctx = {
    store: new Store(emptyState("en")),
    wall: () => now,
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: (id: string, args?: unknown) => {
          ran.push([id, args]);
          return Promise.resolve();
        },
      },
    },
  } as unknown as ShellCtx;
  mountSaid(document.body, ctx, document.createElement("div"));
  const core = {
    call: (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      if (method === "view.get")
        return Promise.reject(Object.assign(new Error("no such view"), { code: "not_found" }));
      return Promise.resolve({});
    },
  };
  mountErisCard(ctx, core);
  const run = (id: string, args?: unknown) =>
    Promise.resolve(commands.get(id)?.(args, { caller: "agent:eris" }));
  const saved = () =>
    calls.filter(([method]) => method === "view.save").map(([, p]) => p) as Array<{
      view: Record<string, unknown>;
      scope: unknown;
    }>;
  return {
    ctx,
    run,
    ran,
    calls,
    saved,
    later: (ms: number) => {
      now += ms;
    },
  };
}

const rain = {
  kind: "bar",
  entries: [
    { title: "Mon", group: "Seoul", value: 3 },
    { title: "Mon", group: "Busan", value: 7 },
  ],
};

describe("keeping her card", () => {
  it("desk.eris.card.keep saves the last card as a universal view named eris.<slug> that passes the spec's schema, and opens it with Undo", async () => {
    const d = desk();
    await d.run(CARD, { title: "Rain this week", chart: rain });
    const kept = await d.run(KEEP, {});
    const id = "eris.rain-this-week";
    const where = `~/.desk/views/${id}.yaml`;
    expect(kept).toEqual({ id, title: "Rain this week", where });
    const [save] = d.saved();
    expect(save?.scope).toEqual(VIEWS);
    expect(save?.view).toMatchObject({
      id,
      title: "Rain this week",
      type: "chart",
      options: { chart: "bar" },
      source: { data: { entries: rain.entries.map((e, i) => ({ id: `p${i + 1}`, ...e })) } },
      provenance: { author: "eris", createdAt: "2026-12-12T10:00:00.000Z" },
    });
    expect(specSchemas().validate(save?.view, UNIVERSAL)).toEqual([]);
    const open = d.ran.find(([command]) => command === "desk.universal.open");
    expect(open?.[1]).toMatchObject({
      id,
      notice: { action: { command: REMOVE, args: { id } } },
    });
    const notice = (open?.[1] as { notice?: { text?: string } } | undefined)?.notice;
    expect(String(notice?.text)).toContain(where);

    // Undo: the view leaves the screen and its file goes.
    await d.run(REMOVE, { id });
    expect(d.ran).toContainEqual(["desk.universal.close", { id }]);
    expect(d.calls).toContainEqual(["view.remove", { id, scope: VIEWS }]);
  });

  it("a card of text, a table and a chart is kept as a page of three sections", async () => {
    const d = desk();
    await d.run(CARD, {
      title: "Rain",
      text: "Busan had more.",
      table: { columns: ["Day", "Seoul", "Busan"], rows: [["Mon", 3, 7]] },
      chart: rain,
    });
    // A new title may be given when it is kept.
    await d.run(KEEP, { title: "Rain by city" });
    const view = d.saved()[0]?.view as { id: string; title: string; sections: unknown[] };
    expect(view.id).toBe("eris.rain-by-city");
    expect(view.title).toBe("Rain by city");
    expect(view.sections).toEqual([
      { type: "text", source: { data: { entries: [{ id: "text", text: "Busan had more." }] } } },
      {
        type: "list",
        source: { data: { entries: [{ id: "r1", title: "Mon", c2: 3, c3: 7 }] } },
        fields: [
          { label: "Seoul", value: "{c2}" },
          { label: "Busan", value: "{c3}" },
        ],
      },
      {
        type: "chart",
        options: { chart: "bar" },
        source: { data: { entries: rain.entries.map((e, i) => ({ id: `p${i + 1}`, ...e })) } },
      },
    ]);
    expect(specSchemas().validate(view, PAGE)).toEqual([]);
  });

  it("keep with no card from the last 10 minutes answers that there is none", async () => {
    const d = desk();
    await expect(d.run(KEEP, {})).rejects.toThrow(/no card/i);
    await d.run(CARD, { text: "Hi" });
    d.later(10 * 60_000 + 1);
    // Folded after its seconds: no answer on screen, and the card is too old.
    answerHub(d.ctx).answers.fold();
    await expect(d.run(KEEP, {})).rejects.toThrow(/no card/i);
    expect(d.saved()).toEqual([]);
  });
});
