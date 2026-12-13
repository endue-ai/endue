/**
 * What Eris can do on this computer (ADR 0643). The core's `system.access` says, need by
 * need, what the system lets the desk use; each assistant feature rests on one or more needs. A
 * feature works when none of its needs is denied or restricted (one not asked yet asks on first
 * use), and is left out when this computer has none of its needs. "뭐 할 수 있어?" on the talk
 * line answers with what works now and, per missing permission, what it would add, naming it.
 * The desk's commands read the needs and open a need's system page, for Settings and for her.
 */
import type {
  BridgeClient,
  Language,
  SystemAccessNeed,
  SystemAccessState,
  SystemNeed,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { replyVoice } from "./local-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";

export const ABILITIES = "desk.eris.abilities";
export const ACCESS = "desk.eris.access";
export const ACCESS_OPEN = "desk.eris.access-open";

/** Each feature and the needs it rests on, in the order she names them. */
const FEATURES = {
  voice: ["microphone", "speech"],
  sees: ["accessibility", "screenRecording"],
  computer: ["accessibility"],
  gestures: ["camera"],
  calendar: ["calendar"],
  reminders: ["reminders"],
  contacts: ["contacts"],
  automation: ["automation"],
  notices: ["notifications"],
} as const satisfies Record<string, readonly SystemNeed[]>;

export type Feature = keyof typeof FEATURES;
const ALL = Object.keys(FEATURES) as Feature[];

/** Denied or restricted: the person (or whoever manages the computer) has to allow it. */
const BLOCKED: ReadonlySet<SystemAccessState> = new Set(["denied", "restricted"]);

/** The features that use `need`. */
export function featuresOf(need: SystemNeed): Feature[] {
  return ALL.filter((f) => (FEATURES[f] as readonly SystemNeed[]).includes(need));
}

export interface Abilities {
  /** What works now. */
  ready: Feature[];
  /** Per missing permission, what allowing it would add. */
  more: { need: SystemNeed; features: Feature[] }[];
}

export function abilitiesOf(needs: readonly SystemAccessNeed[]): Abilities {
  const state = new Map(needs.map((n) => [n.need, n.state]));
  // A need this computer has not (or that was not answered) does not hold a feature back.
  const here = (f: Feature) =>
    FEATURES[f].filter((need) => (state.get(need) ?? "unsupported") !== "unsupported");
  const blockers = (f: Feature) =>
    here(f).filter((need) => BLOCKED.has(state.get(need) ?? "unsupported"));
  const shown = ALL.filter((f) => here(f).length > 0);
  const ready = shown.filter((f) => blockers(f).length === 0);
  const more: Abilities["more"] = [];
  for (const { need } of needs) {
    // Only what this one permission would add on its own.
    const features = shown.filter((f) => {
      const held = blockers(f);
      return held.length === 1 && held[0] === need;
    });
    if (features.length > 0 && !more.some((m) => m.need === need)) more.push({ need, features });
  }
  return { ready, more };
}

/** Her answer to "뭐 할 수 있어?", in `lang`. */
export function abilitiesLine(lang: Language, needs: readonly SystemAccessNeed[]): string {
  const t = (key: Parameters<typeof erisText>[1], params?: Record<string, string>) =>
    erisText(lang, key, params);
  const list = (features: Feature[]) =>
    new Intl.ListFormat(lang, { type: "conjunction" }).format(
      features.map((f) => t(`feature.${f}`)),
    );
  const { ready, more } = abilitiesOf(needs);
  const parts = [t("abilities.lead")];
  parts.push(
    ready.length > 0 ? t("abilities.ready", { features: list(ready) }) : t("abilities.none"),
  );
  for (const m of more)
    parts.push(t("abilities.more", { need: t(`need.${m.need}`), features: list(m.features) }));
  if (more.length === 0 && ready.length > 0) parts.push(t("abilities.all"));
  // A sentence that ends in an ideographic full stop needs no space after it.
  return parts.reduce((line, part) => (/[。！？]$/.test(line) ? line + part : `${line} ${part}`));
}

const ASKS = [
  "뭐 할 수 있어",
  "뭘 할 수 있어",
  "넌 뭘 할 수 있어",
  "너는 뭘 할 수 있어",
  "넌 뭐 할 수 있어",
  "뭐 할 줄 알아",
  "뭘 할 줄 알아",
  "무엇을 할 수 있어",
  "what can you do",
  "what can you do here",
  "what can you do for me",
  "what are you able to do",
  "何ができる",
  "何ができますか",
  "なにができる",
  "你能做什么",
  "你可以做什么",
  "你会做什么",
  "que peux-tu faire",
  "que sais-tu faire",
  "qu'est-ce que tu peux faire",
  "was kannst du",
  "was kannst du alles",
  "was kannst du tun",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，、「」"'“”‘’«»-]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const ASKED = new Set(ASKS.map(plain));

/** Whether a typed line asks what she can do here, and nothing more. */
export function abilitiesIntent(text: string): boolean {
  return ASKED.has(plain(text));
}

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime">;

export interface AbilitiesOptions {
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

/** The desk's three commands: read the needs, open one's system page, say what she can do. */
export function mountAbilities(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: AbilitiesOptions = {},
): () => void {
  const { store, runtime } = ctx;
  const commands = runtime.commands;
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(
    () => mannerOf(store.get()).voice,
    options.speak ?? replyVoice(ctx.bridge.voice),
  );
  const read = async () => (await core.call("system.access", {})).needs;

  const offs = [
    commands?.define(ACCESS, {
      title: () => erisText(lang(), "abilities.accessTitle"),
      owner: "desk",
      run: read,
    }),
    commands?.define(ACCESS_OPEN, {
      title: () => erisText(lang(), "abilities.openTitle"),
      owner: "desk",
      run: async (args?: unknown) => {
        const need = (args as { need?: SystemNeed } | undefined)?.need;
        if (!need) throw new Error("which permission to open: { need }");
        return core.call("system.accessOpen", { need });
      },
    }),
    commands?.define(ABILITIES, {
      title: () => erisText(lang(), "abilities.title"),
      owner: "desk",
      keywords: ["what can you do", "permissions", "뭐 할 수 있어", "권한"],
      run: async () => {
        const line = abilitiesLine(lang(), await read());
        ctx.eris.say(line);
        aloud(line, lang());
      },
    }),
  ];
  return () => {
    for (const off of offs) off?.();
  };
}
