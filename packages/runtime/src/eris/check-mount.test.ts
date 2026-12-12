/**
 * Acceptance tests of #1323 (JV-26) on the desk: desk.eris.check is a read-only agent tool of the
 * desk's that answers the brain how many parts are missing and what to say.
 */
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { CHECK_COMMAND } from "./check";
import { mountCheck } from "./check-mount";

function desk() {
  const defined = new Map<string, CommandSpec>();
  const ctx = {
    store: new Store(emptyState("ko")),
    runtime: {
      commands: {
        define: vi.fn((id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        }),
      },
    },
  } as unknown as ShellCtx;
  return { ctx, defined };
}

describe("desk.eris.check", () => {
  it("is a read-only agent tool of the desk's that answers what is missing", async () => {
    const { ctx, defined } = desk();
    const off = mountCheck(ctx);
    const spec = defined.get(CHECK_COMMAND);
    expect(spec?.owner).toBe("desk");
    expect(spec?.agent?.readOnly).toBe(true);
    expect(spec?.agent?.description).toContain("never that a missing part is done");
    const title = spec?.title;
    expect(typeof title === "function" ? title() : title).toBe("끝내기 전 확인하기");
    const answer = await spec?.run(
      {
        parts: [
          { part: "제목", state: "met", evidence: "endue.mail.edit" },
          { part: "첨부", state: "missing" },
        ],
      },
      {} as never,
    );
    expect(answer).toMatchObject({ parts: 2, missing: ["첨부"] });
    off();
    expect(defined.has(CHECK_COMMAND)).toBe(false);
  });

  it("a desk without commands mounts nothing and stops cleanly", () => {
    const ctx = { store: new Store(emptyState("en")), runtime: {} } as unknown as ShellCtx;
    expect(() => mountCheck(ctx)()).not.toThrow();
  });
});
