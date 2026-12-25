// Push to talk (#1120): Eris's shortcut held opens a spoken turn without her name, and letting it go
// ends the line, so she answers what was said while it was held. Hey Eris need not be on.
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { pushToTalk } from "./push";
import { defineSummon } from "./summon";
import type { TalkPhase } from "./talk";

function talk(start: TalkPhase = "off") {
  const t = {
    phase: start,
    toggle: vi.fn((_now: number) => {
      t.phase = t.phase === "listening" ? "thinking" : "listening";
    }),
  };
  return t;
}

describe("push to talk", () => {
  it("listens while held and ends the line when let go", () => {
    const t = talk();
    const push = pushToTalk(t, () => 100);
    push.down();
    expect(t.phase).toBe("listening");
    push.down();
    expect(t.toggle).toHaveBeenCalledTimes(1);
    push.up();
    expect(t.phase).toBe("thinking");
    push.up();
    expect(t.toggle).toHaveBeenCalledTimes(2);
  });

  it("a release with nothing held, or while she speaks, changes nothing", () => {
    const t = talk("speaking");
    const push = pushToTalk(t, () => 0);
    push.up();
    push.down();
    expect(t.toggle).not.toHaveBeenCalled();
  });

  it("lets a held shortcut cut into a spoken receipt while the workers stay active", () => {
    const t = talk("speaking");
    const push = pushToTalk(
      t,
      () => 0,
      () => true,
    );
    push.down();
    expect(t.phase).toBe("listening");
    push.down();
    push.up();
    expect(t.phase).toBe("thinking");
    expect(t.toggle).toHaveBeenCalledTimes(2);
  });

  it("works while a line of hers thinks: that line goes on (ADR 0770)", () => {
    const t = talk("thinking");
    const push = pushToTalk(t, () => 0);
    push.down();
    expect(t.phase).toBe("listening");
    push.up();
    expect(t.toggle).toHaveBeenCalledTimes(2);
  });

  it("is the summon command with hold down and up", async () => {
    const store = new Store(emptyState("en"));
    const run = vi.fn(async (_id: string) => {});
    const define = vi.fn((_id: string, _spec: { run(args: unknown): unknown }) => () => {});
    const ctx = { store, runtime: { commands: { define, run } } } as unknown as ShellCtx;
    const hold = { down: vi.fn(), up: vi.fn() };
    defineSummon(ctx, hold);
    const summon = define.mock.calls[0]?.[1];
    await summon?.run({ hold: "down" });
    await summon?.run({ hold: "up" });
    expect(hold.down).toHaveBeenCalledOnce();
    expect(hold.up).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });
});
