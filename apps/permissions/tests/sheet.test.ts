import { describe, expect, it } from "vitest";
import type { Permission, PermPromptData } from "../../../packages/bridge/src/index";
import { JOIN_MS, MOST } from "../ui/together.js";
import { appInfo, type Handlers, MANAGE, type Mounted, mount } from "./harness";

// Requests that come together are asked on one sheet with one answer (ADR 0998): the desk's three
// after a first run (the calendar, the mail, the weather) were three cards in a row. Here the app
// runs on the SDK's test host with a clock of its own, so a sheet's first moment can pass.

const EVENTS: Permission = { permission: "data:read", kinds: ["event"] };
const MAIL: Permission = { permission: "data:read", kinds: ["message"] };
const WEATHER: Permission = { permission: "net:fetch", hosts: ["api.met.no", "ipapi.co"] };

const ask = (
  promptId: string,
  permission: Permission,
  extra: Partial<PermPromptData> = {},
): PermPromptData => ({
  promptId,
  caller: "desk",
  permission,
  reason: `Why ${promptId}`,
  duration: "always",
  ...extra,
});

function core(extra: Handlers = {}): Handlers {
  return {
    "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
    "events.subscribe": () => ({ subscriptionId: "sub-1" }),
    "perm.list": () => ({ grants: [] }),
    "perm.answer": () => ({}),
    ...extra,
  };
}

interface Asked extends Mounted {
  later(ms: number): number;
  come(...prompts: PermPromptData[]): Promise<void>;
}

async function asked(handlers: Handlers, ...prompts: PermPromptData[]): Promise<Asked> {
  let clock = 5000;
  const mounted = await mount(handlers, undefined, undefined, { now: () => clock });
  const come = async (...more: PermPromptData[]) => {
    for (const data of more) mounted.host.emit({ event: "perm.prompt", data });
    await mounted.settle();
  };
  await come(...prompts);
  return { ...mounted, later: (ms) => (clock += ms), come };
}

const three = () => [ask("cal", EVENTS), ask("mail", MAIL), ask("sky", WEATHER)];
const answers = (m: Mounted) =>
  (m.params("perm.answer") as Array<{ promptId: string; granted: boolean }>)
    .map((a) => `${a.promptId}:${a.granted ? "yes" : "no"}`)
    .sort();

describe("requests that come together", () => {
  it("are one sheet: a row each with what it is for, and one Allow for all of them", async () => {
    const m = await asked(core(), ...three());
    expect(m.host.visible).toBe(true);
    expect(m.view.prompts.at(-1)).toMatchObject({
      promptId: "cal",
      title: "endue asks for 3 permissions",
      caller: { id: "desk", kind: "The desk itself" },
      recommended: true,
      waiting: 0,
      allowLabel: "Allow all",
      canAllow: true,
      rows: [
        { promptId: "cal", permission: "Read your events", scope: "", reason: "Why cal", on: true },
        {
          promptId: "mail",
          permission: "Read your messages",
          scope: "",
          reason: "Why mail",
          on: true,
        },
        {
          promptId: "sky",
          permission: "Use the network",
          scope: "api.met.no, ipapi.co",
          reason: "Why sky",
          on: true,
        },
      ],
    });
    await m.app.answer("always");
    await m.settle();
    expect(m.params("perm.answer")).toEqual(
      ["cal", "mail", "sky"].map((promptId) => ({
        promptId,
        granted: true,
        duration: "always",
        scope: MANAGE,
      })),
    );
    expect(m.view.statuses.at(-1)).toBe("Allowed endue 3 permissions.");
    // Nothing is left to ask: the overlay goes, and nothing was refused.
    expect(m.view.prompts.at(-1)).toBeNull();
    expect(m.host.visible).toBe(false);
    expect(m.view.refused.at(-1) ?? []).toEqual([]);
  });

  it("allows the rows left on and refuses the ones switched off, which are listed", async () => {
    const m = await asked(core(), ...three());
    m.app.turn("mail", false);
    expect(m.view.prompts.at(-1)).toMatchObject({
      allowLabel: "Allow the 2 switched on",
      canAllow: true,
      recommended: true,
    });
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.on)).toEqual([true, false, true]);
    await m.app.answer("always");
    await m.settle();
    expect(answers(m)).toEqual(["cal:yes", "mail:no", "sky:yes"]);
    expect(m.view.statuses.at(-1)).toBe("Allowed endue 2, and left 1 off.");
    // What was left off can be taken back from the list, as any refusal.
    expect(m.view.refused.at(-1)?.map((item) => item.permission)).toEqual(["Read your messages"]);
    const refusal = (m.params("perm.answer") as Array<Record<string, unknown>>).find(
      (a) => a.promptId === "mail",
    );
    expect(refusal).toEqual({ promptId: "mail", granted: false, scope: MANAGE });
  });

  it("with every row off has nothing to allow; Don't allow refuses them all", async () => {
    const m = await asked(core(), ...three());
    for (const id of ["cal", "mail", "sky"]) m.app.turn(id, false);
    expect(m.view.prompts.at(-1)).toMatchObject({ canAllow: false, recommended: false });
    await m.app.answer("always");
    await m.settle();
    expect(m.params("perm.answer")).toEqual([]);
    expect(m.host.visible).toBe(true);
    // Back on, a row is allowed again; a turn of what is no row changes nothing.
    m.app.turn("cal", true);
    m.app.turn("nobody", false);
    expect(m.view.prompts.at(-1)).toMatchObject({ allowLabel: "Allow the 1 switched on" });
    await m.app.answer("refuse");
    await m.settle();
    expect(answers(m)).toEqual(["cal:no", "mail:no", "sky:no"]);
    expect(m.view.statuses.at(-1)).toBe("Did not allow endue's 3 requests.");
    expect(m.view.refused.at(-1)).toHaveLength(3);
    expect(m.host.visible).toBe(false);
  });

  it("Escape refuses the whole sheet, and a second press of an answer asks the core once", async () => {
    const m = await asked(core(), ...three());
    expect(m.app.key("Escape")).toBe(true);
    void m.app.answer("always");
    void m.app.answer("refuse");
    await m.settle();
    expect(answers(m)).toEqual(["cal:no", "mail:no", "sky:no"]);
  });

  it("takes no shorter answer and no parent folder", async () => {
    const m = await asked(core(), ...three());
    for (const choice of ["once", "session", "parent", "allow", "deny", "list"] as const) {
      await m.app.answer(choice as never);
    }
    await m.settle();
    expect(m.params("perm.answer")).toEqual([]);
    expect(m.view.prompts.at(-1)?.rows).toHaveLength(3);
  });
});

describe("what never joins a sheet", () => {
  it("another caller's request, an agent's, a broad one: each is a card of its own", async () => {
    const notes = ask(
      "n1",
      { permission: "fs:read", paths: ["~/Notes/**"] },
      {
        caller: "example.notes",
      },
    );
    const agent = ask("a1", MAIL, { caller: "agent:tin" });
    const broad = ask("b1", { permission: "fs:read", paths: ["~/**"] });
    const m = await asked(core(), ask("cal", EVENTS), notes, agent, broad, ask("mail", MAIL));
    // The desk's two plain ones together; the three others wait behind them.
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["cal", "mail"]);
    expect(m.view.prompts.at(-1)).toMatchObject({ waiting: 3 });
    await m.app.answer("always");
    await m.settle();
    for (const [id, recommended] of [
      ["n1", true],
      ["a1", true],
      ["b1", false],
    ] as const) {
      const card = m.view.prompts.at(-1);
      expect(card).toMatchObject({ promptId: id, recommended });
      expect(card?.rows).toBeUndefined();
      await m.app.answer("refuse");
      await m.settle();
    }
    expect(m.host.visible).toBe(false);
  });

  it("a request that offers its parent folder keeps its second Allow", async () => {
    const folder: Permission = { permission: "fs:read", paths: ["~/Pictures/2026/**"] };
    const parent: Permission = { permission: "fs:read", paths: ["~/Pictures/**"] };
    const caller = { caller: "example.notes" };
    const m = await asked(
      core(),
      ask("p1", folder, { ...caller, parent }),
      ask("p2", { permission: "fs:read", paths: ["~/Notes/**"] }, caller),
    );
    expect(m.view.prompts.at(-1)).toMatchObject({
      promptId: "p1",
      parent: { label: "Allow all of ~/Pictures" },
      waiting: 1,
    });
    expect(m.view.prompts.at(-1)?.rows).toBeUndefined();
  });
});

describe("a sheet's rows are fixed after its first moment", () => {
  it("a request that comes within it joins; one that comes later waits for the next card", async () => {
    const m = await asked(core(), ask("cal", EVENTS));
    expect(m.view.prompts.at(-1)?.rows).toBeUndefined();
    m.later(JOIN_MS - 1);
    await m.come(ask("mail", MAIL));
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["cal", "mail"]);
    m.later(1);
    await m.come(ask("sky", WEATHER));
    // The sheet is as the person saw it: two rows, and one more request waiting.
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["cal", "mail"]);
    expect(m.view.prompts.at(-1)).toMatchObject({ waiting: 1, allowLabel: "Allow all" });
    await m.app.answer("always");
    await m.settle();
    expect(answers(m)).toEqual(["cal:yes", "mail:yes"]);
    // The late one is the next card, alone, asked as any request is.
    expect(m.view.prompts.at(-1)).toMatchObject({ promptId: "sky", waiting: 0 });
    expect(m.view.prompts.at(-1)?.rows).toBeUndefined();
    expect(m.view.statuses.at(-1)).toBe(
      "Allowed endue 2 permissions. Next: endue asks for permission.",
    );
  });

  it("a card that stood alone stays alone, and the two that came later share the next", async () => {
    const m = await asked(core(), ask("cal", EVENTS));
    m.later(JOIN_MS * 10);
    await m.come(ask("mail", MAIL), ask("sky", WEATHER));
    expect(m.view.prompts.at(-1)).toMatchObject({ promptId: "cal", waiting: 2 });
    expect(m.view.prompts.at(-1)?.rows).toBeUndefined();
    await m.app.answer("refuse");
    await m.settle();
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["mail", "sky"]);
    expect(m.view.prompts.at(-1)).toMatchObject({ title: "endue asks for 2 permissions" });
  });

  it("holds six rows; the rest are the next sheet", async () => {
    const many = Array.from({ length: MOST + 2 }, (_, i) =>
      ask(`p${i}`, { permission: "net:fetch", hosts: [`h${i}.example`] }),
    );
    const m = await asked(core(), ...many);
    expect(m.view.prompts.at(-1)?.rows).toHaveLength(MOST);
    expect(m.view.prompts.at(-1)).toMatchObject({ waiting: 2 });
    await m.app.answer("always");
    await m.settle();
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["p6", "p7"]);
  });
});

describe("a sheet while other things happen", () => {
  it("lets go of a row another prompter answered, and is a card with one left", async () => {
    const m = await asked(core(), ...three());
    m.later(JOIN_MS * 5);
    m.host.emit({ event: "perm.settled", data: { kind: "prompt", id: "mail" } });
    await m.settle();
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["cal", "sky"]);
    m.host.emit({ event: "perm.settled", data: { kind: "prompt", id: "sky" } });
    await m.settle();
    expect(m.view.prompts.at(-1)).toMatchObject({
      promptId: "cal",
      title: "endue asks for permission",
    });
    expect(m.view.prompts.at(-1)?.rows).toBeUndefined();
    await m.app.answer("always");
    await m.settle();
    expect(answers(m)).toEqual(["cal:yes"]);
  });

  it("the front row answered elsewhere leaves the rest as the next sheet, all rows on again", async () => {
    const m = await asked(core(), ...three());
    m.app.turn("sky", false);
    m.host.emit({ event: "perm.settled", data: { kind: "prompt", id: "cal" } });
    await m.settle();
    const next = m.view.prompts.at(-1);
    expect(next?.rows?.map((row) => [row.promptId, row.on])).toEqual([
      ["mail", true],
      ["sky", true],
    ]);
  });

  it("says so when the core fails one answer, and still moves on", async () => {
    let calls = 0;
    const m = await asked(
      core({
        "perm.answer": () => {
          calls += 1;
          if (calls === 2) throw new Error("already decided");
          return {};
        },
      }),
      ...three(),
    );
    await m.app.answer("always");
    await m.settle();
    expect(m.view.statuses.at(-1)).toBe("Could not answer endue: internal.");
    // The two the core did take are answered; none is asked again.
    expect(answers(m)).toEqual(["cal:yes", "mail:yes", "sky:yes"]);
    expect(m.view.prompts.at(-1)).toBeNull();
    expect(m.host.visible).toBe(false);
  });

  it("comes back as a sheet after the page loads again, from the cards it kept", async () => {
    const first = await asked(core(), ...three());
    const kept = first.host.state as { cards?: unknown };
    expect(Array.isArray(kept?.cards) && kept.cards.length).toBe(3);
    // On the page's own clock, as the desk runs it: what waits together is asked together.
    const pending = { "perm.pending": () => ({ prompts: three(), approvals: [] }) };
    const again = await mount(core(pending), kept, undefined, {});
    expect(again.view.prompts.at(-1)?.rows).toHaveLength(3);
    expect(again.view.prompts.at(-1)).toMatchObject({ allowLabel: "Allow all", waiting: 0 });
  });

  it("an approval in front is asked first; the sheet follows it", async () => {
    const m = await asked(core({ "perm.approve": () => ({}) }));
    m.host.emit({
      event: "perm.approval",
      data: {
        approvalId: "ap1",
        caller: "agent:tin",
        action: "fs.write",
        permission: { permission: "fs:write", paths: ["~/Notes/**"] },
        target: "~/Notes/a.md",
      },
    });
    await m.come(...three());
    expect(m.view.approvals.at(-1)).toMatchObject({ approvalId: "ap1", waiting: 3 });
    expect(m.view.prompts.at(-1)).toBeNull();
    await m.app.answer("deny");
    await m.settle();
    expect(m.view.approvals.at(-1)).toBeNull();
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.promptId)).toEqual(["cal", "mail", "sky"]);
  });

  it("is worded in the desk's language, with its counter", async () => {
    let clock = 0;
    const m = await mount(core(), undefined, "ko", { now: () => clock });
    for (const data of three()) m.host.emit({ event: "perm.prompt", data });
    await m.settle();
    clock += 1;
    expect(m.view.prompts.at(-1)).toMatchObject({
      title: "endue의 권한 요청 3가지",
      caller: { kind: "데스크 자체" },
      allowLabel: "모두 허용",
    });
    expect(m.view.prompts.at(-1)?.rows?.map((row) => row.permission)).toEqual([
      "일정 읽기",
      "메시지 읽기",
      "네트워크 사용",
    ]);
    m.app.turn("sky", false);
    expect(m.view.prompts.at(-1)).toMatchObject({ allowLabel: "켜 둔 2가지만 허용" });
    await m.app.answer("always");
    await m.settle();
    expect(m.view.statuses.at(-1)).toBe(
      "endue의 요청 2가지를 허용하고 1가지는 허용하지 않았습니다.",
    );
  });
});
