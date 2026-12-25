/**
 * Her questions on the phone (ADR 0646). The desk's questions (`eris/asks.ts`, ADR 0621) go to the
 * open phone pages with phone.asks whenever they change; a tier 3 one carries a two-digit number
 * made for the phone, never the one on the desk's screen. A phone's line comes here first
 * (phone.line) and is answered with phone.lineTaken, read as an answer from away is
 * (`eris/ask-afar.ts`); "at the desk" leaves the question in front for the desk and takes it off the
 * phone until it is asked anew. A line that answers nothing is not taken and goes on to Eris. The
 * queue stays the one place that decides.
 */
import type { BridgeClient, Language, PhoneAsk } from "@endue-ai/bridge";
import { readAfar } from "../eris/ask-afar";
import { type Ask, type Asks, LATER_MS } from "../eris/asks";
import { type PhoneCopy, phoneText } from "./copy";

/** "At the desk" in the desk's languages: the question waits for the desk. */
const AT_DESK = [
  "책상에서",
  "데스크에서",
  "at the desk",
  "at my desk",
  "デスクで",
  "在桌前",
  "au bureau",
  "am schreibtisch",
];

const plain = (line: string) =>
  line
    .toLowerCase()
    .replace(/[.,!?~…。！？、，"“”「」]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

/** Whether `line` leaves the question for the desk. */
export const atTheDesk = (line: string): boolean => {
  const text = plain(line);
  return AT_DESK.some((words) => text.includes(words));
};

export interface PhoneAsksOptions {
  lang(): Language;
  now(): number;
  /** Picks a tier 3 question's number for the phone (tests fix it). */
  random?: () => number;
}

interface Verdict {
  taken: boolean;
  reply?: string;
}

export function mountPhoneAsks(
  asks: Asks,
  core: Pick<BridgeClient, "call" | "onEvent">,
  options: PhoneAsksOptions,
): () => void {
  const random = options.random ?? Math.random;
  const t = (key: PhoneCopy, params?: Record<string, string | number>) =>
    phoneText(options.lang(), key, params);
  /** The phone's number of each tier 3 question. */
  const codes = new Map<string, number>();
  /** Questions left for the desk, with the line they had then. */
  const atDesk = new Map<string, string>();
  /** Questions put off on the phone, until when. */
  const later = new Map<string, number>();
  let sent: string | undefined;
  let wake: ReturnType<typeof setTimeout> | undefined;

  const shown = (): Ask[] => {
    const now = options.now();
    return asks.list().filter((a) => atDesk.get(a.id) !== a.line && (later.get(a.id) ?? 0) <= now);
  };
  const codeOf = (ask: Ask): number => {
    const desk = asks.asked();
    const taken = new Set([...codes].filter(([id]) => id !== ask.id).map(([, code]) => code));
    if (desk?.code !== undefined && desk.ask.id === ask.id) taken.add(desk.code);
    let code = codes.get(ask.id);
    while (code === undefined || taken.has(code)) code = 10 + Math.floor(random() * 90);
    codes.set(ask.id, code);
    return code;
  };
  const publish = () => {
    const ids = new Set(asks.list().map((a) => a.id));
    for (const map of [codes, atDesk, later])
      for (const id of map.keys()) if (!ids.has(id)) map.delete(id);
    const items: PhoneAsk[] = shown().map((a) => ({
      id: a.id,
      line: a.line,
      tier: a.tier,
      ...(a.tier === 3 ? { code: codeOf(a) } : {}),
    }));
    const next = JSON.stringify(items);
    if (next === sent) return;
    sent = next;
    void core.call("phone.asks", { items }).catch(() => {});
  };
  const putOff = (ask: Ask) => {
    later.set(ask.id, options.now() + LATER_MS);
    clearTimeout(wake);
    wake = setTimeout(publish, LATER_MS + 1);
  };

  /** Run `act`, done with `ask` first, as the desk does; what she says back. */
  const run = async (ask: Ask, act: () => unknown, done: PhoneCopy = "yes"): Promise<Verdict> => {
    asks.drop(ask.id);
    try {
      await act();
      return { taken: true, reply: t(done) };
    } catch {
      return { taken: true, reply: t("failed") };
    }
  };
  const read = async (line: string): Promise<Verdict> => {
    const list = shown();
    const front = list[0];
    if (!front) return { taken: false };
    if (atTheDesk(line)) {
      atDesk.set(front.id, front.line);
      publish();
      return { taken: true, reply: t("atDesk") };
    }
    const taken = readAfar(line, options.lang(), list, codeOf);
    if (!taken) return { taken: false };
    const { ask } = taken;
    switch (taken.kind) {
      case "yes":
        return run(ask, () => ask.yes?.());
      case "conversation":
        return run(ask, () => ask.conversation?.());
      case "no":
        return run(ask, () => ask.no?.(), "no");
      case "reply":
        return run(ask, () => ask.reply?.(taken.line), "sent");
      case "later":
        putOff(ask);
        publish();
        return { taken: true, reply: t("later") };
      case "change":
        asks.drop(ask.id);
        void Promise.resolve()
          .then(() => ask.change?.(taken.line))
          .catch(() => {});
        return { taken: false };
      case "again": {
        if (taken.why === "unclear") return { taken: true, reply: t("unclear") };
        const key = taken.why === "wrong" ? "wrongNumber" : "number";
        return { taken: true, reply: t(key, { code: codeOf(ask) }) };
      }
    }
  };

  const offChange = asks.onChange(publish);
  const offLine = core.onEvent((event) => {
    if (event.event !== "phone.line") return;
    const { lineId, text } = event.data;
    void read(text)
      .then(
        (verdict) => core.call("phone.lineTaken", { lineId, ...verdict }),
        () => core.call("phone.lineTaken", { lineId, taken: false }),
      )
      .catch(() => {});
  });
  // A page that was open before the runtime started shows what waits now, or nothing.
  sent = undefined;
  publish();
  return () => {
    offChange();
    offLine();
    clearTimeout(wake);
  };
}
