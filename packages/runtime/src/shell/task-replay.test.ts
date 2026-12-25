/**
 * Acceptance tests of #1734 (ADR 0831): a task whose turn went to another app's window has a replay,
 * and its Replay opens `endue.replay` on that turn; a task that stayed on the desk has none.
 */
import { describe, expect, test } from "vitest";
import type { OfficialApp } from "../official/catalog";
import { INSTALL_OFFICIAL } from "../official/needed";
import {
  installReplay,
  openReplay,
  REPLAY_APP,
  REPLAY_OPEN,
  replayable,
  replayControl,
} from "./task-replay";

const row = (os?: string) => ({
  key: os ?? "desk",
  state: "done",
  calls: 1,
  ...(os ? { os } : {}),
});

describe("a task's replay", () => {
  test("is there once the task went to another app's window under its turn", () => {
    expect(replayable({ turnId: "turn-41", steps: [row("Mail")] as never })).toBe(true);
    expect(replayable({ turnId: "turn-41", steps: [row()] as never })).toBe(false);
    expect(replayable({ steps: [row("Mail")] as never })).toBe(false);
  });

  test("opens the replays' window on the task's turn", async () => {
    const ran: Array<[string, unknown]> = [];
    const commands = {
      run: async (id: string, args?: unknown) => {
        ran.push([id, args]);
        return { opened: true };
      },
      list: () => [],
    };
    await openReplay({ commands, notify: () => {} }, { turnId: "turn-41" });
    expect(ran).toEqual([[REPLAY_OPEN, { id: "turn-41" }]]);
    await openReplay({ commands, notify: () => {} }, {});
    expect(ran).toHaveLength(1);
  });
});

describe("the task row's replay control (#1944)", () => {
  const NAMES = {
    en: "Replay",
    ko: "다시보기",
    ja: "リプレイ",
    zh: "回放",
    fr: "Relecture",
    de: "Wiederholung",
  };
  const official: OfficialApp[] = [
    { id: REPLAY_APP, groups: [], icon: null, names: NAMES, commands: [] },
  ];
  const listed = (ids: string[]) =>
    ids.map((id) => ({ id, status: "ready", enabled: true, builtIn: true, revision: 1 })) as never;

  test("is Replay while the replays' app is installed, on or off", () => {
    expect(replayControl(listed([REPLAY_APP]), "en", official)).toEqual({ kind: "open" });
    expect(replayControl(listed([REPLAY_APP]), "en", [])).toEqual({ kind: "open" });
  });

  test("offers the install by name while it is missing and official", () => {
    expect(replayControl(listed([]), "ko", official)).toEqual({
      kind: "install",
      name: "다시보기",
    });
  });

  test("is nothing while it is missing and not official", () => {
    expect(replayControl(listed([]), "en", [])).toBeUndefined();
  });

  test("a press on the install runs the official install of the replays' app", async () => {
    const ran: Array<[string, unknown]> = [];
    const desk = {
      commands: {
        run: async (id: string, args?: unknown) => ran.push([id, args]),
        list: () => [],
      },
      notify: () => {},
    };
    await installReplay(desk as never);
    expect(ran).toEqual([[INSTALL_OFFICIAL, { app: REPLAY_APP }]]);
  });

  test("says why the replay did not open, instead of swallowing it", async () => {
    const notices: Array<{ title: string; body?: string; level?: string }> = [];
    const desk = {
      commands: {
        run: async () => {
          throw new Error(`${REPLAY_OPEN}: no replay is kept for this turn`);
        },
        list: () => [{ id: REPLAY_OPEN, title: "Replay: open" }],
      },
      notify: (input: { title: string; body?: string; level?: string }) => notices.push(input),
    };
    expect(await openReplay(desk as never, { turnId: "turn-41" })).toBe(false);
    expect(notices).toEqual([
      expect.objectContaining({
        title: "Replay: open failed",
        body: "no replay is kept for this turn",
        level: "error",
      }),
    ]);
  });
});
