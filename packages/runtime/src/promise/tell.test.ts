// Acceptance tests of #1315 (JV-18): how Eris says a promise that came due, as the room allows.
import type { AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { Book } from "./book";
import { Teller } from "./tell";
import { MINUTE, type Pledge } from "./types";

const T0 = Date.parse("2026-12-14T05:00:00Z");
const state = (active: string[]): AttentionState =>
  ({
    active,
    unknown: [],
    voice: active.length === 0,
    hud: true,
    listen: true,
    since: "",
  }) as AttentionState;

function rig(attention?: Attention) {
  const book = new Book();
  const said: string[] = [];
  const shown: string[] = [];
  const recorded: string[] = [];
  let chimes = 0;
  let locked = false;
  let busy = false;
  const teller = new Teller({
    out: {
      say: (line) => said.push(line),
      show: (line) => shown.push(line),
      chime: () => {
        chimes++;
      },
    },
    lang: () => "ko",
    attention,
    locked: () => locked,
    busy: () => busy,
    stands: (id) => !book.cancelled(id) && book.get(id)?.state !== "waiting",
    record: (_p, line) => recorded.push(line),
    now: () => T0,
  });
  const due = (about: string, kind: Pledge["kind"] = "reminder") => {
    const p = book.add(
      kind === "timer"
        ? { kind, about, lang: "ko", at: T0 + MINUTE, length: 5 * MINUTE }
        : { kind, about, lang: "ko", at: T0 + MINUTE },
      T0,
    );
    book.told(p.id, T0 + MINUTE);
    return book.get(p.id) as Pledge;
  };
  return {
    book,
    teller,
    said,
    shown,
    recorded,
    due,
    chimes: () => chimes,
    lock: (now: boolean) => {
      locked = now;
    },
    work: (now: boolean) => {
      busy = now;
    },
  };
}

describe("telling a promise", () => {
  it("said aloud with a chime when her voice is free", () => {
    const attention = new Attention();
    attention.take(state([]));
    const r = rig(attention);
    expect(r.teller.tell(r.due("빨래 꺼내라고"))).toBe("say");
    expect(r.said).toEqual(["빨래 꺼내라고 하셨던 시간이에요."]);
    expect(r.chimes()).toBe(1);
    const timer = r.due("", "timer");
    r.teller.tell(timer);
    expect(r.said[1]).toBe("5분 타이머가 끝났어요.");
  });

  it("held in a meeting: a chime and a HUD card now, said after the meeting", () => {
    const attention = new Attention();
    attention.take(state(["meeting"]));
    const r = rig(attention);
    expect(r.teller.tell(r.due("보고서 내라고"))).toBe("show");
    expect(r.shown).toEqual(["보고서 내라고 하셨던 시간이에요."]);
    expect(r.said).toEqual([]);
    expect(r.chimes()).toBe(1);
    attention.take(state([]));
    expect(r.said).toEqual(["보고서 내라고 하셨던 시간이에요."]);
  });

  it("a promise cancelled while held is not said", () => {
    const attention = new Attention();
    attention.take(state(["meeting"]));
    const r = rig(attention);
    const p = r.due("물 마시라고");
    r.teller.tell(p);
    r.book.cancel(p.id);
    attention.take(state([]));
    expect(r.said).toEqual([]);
  });

  it("a locked screen holds it until unlock", () => {
    const r = rig();
    r.lock(true);
    expect(r.teller.tell(r.due("전화하라고"))).toBe("hold");
    expect(r.said).toEqual([]);
    expect(r.teller.waiting()).toHaveLength(1);
    r.teller.again();
    expect(r.said).toEqual([]);
    r.lock(false);
    r.teller.again();
    expect(r.said).toEqual(["전화하라고 하셨던 시간이에요."]);
    // Her own turn holds it too, until it ends.
    r.work(true);
    r.teller.tell(r.due("산책하라고"));
    expect(r.said).toHaveLength(1);
    r.work(false);
    r.teller.again();
    expect(r.said).toHaveLength(2);
  });

  it("a promise is said even past the feed's daily limit and with manner set to speak first never", () => {
    // Telling reads neither: only the room (and her voice switch, where the desk wires it) holds it.
    const r = rig();
    for (let i = 0; i < 40; i++) r.teller.tell(r.due(`일 ${i}`));
    expect(r.said).toHaveLength(40);
  });

  it("a due promise lands in the feed as told, so what was missed lists it", () => {
    const attention = new Attention();
    attention.take(state(["sharing"]));
    const r = rig(attention);
    r.teller.tell(r.due("빨래 꺼내라고"));
    expect(r.recorded).toEqual(["빨래 꺼내라고 하셨던 시간이에요."]);
  });
});
