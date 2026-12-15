/**
 * When a line needed a permission the system has not given (JV-20b, ADR 0644). A command of her
 * turn, or of a short line, answered an error (`brain.turn` tool-result `ok: false`); the
 * command's family names the permissions it rests on, and `system.access` must say one of them is
 * denied or restricted. Once that turn ends she says so in one line and offers to open it,
 * answered in words like her other offers (ADR 0625): yes opens its page of the system's
 * settings. At most once a day per permission, kept on this computer.
 */
import type {
  BridgeClient,
  BridgeEvent,
  Language,
  SystemAccessState,
  SystemNeed,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Feature } from "./abilities";
import { erisText } from "./copy";
import { replyVoice } from "./local-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { OFFER_MS, offersFor } from "./offer";

/** The local day each permission was last offered: `{ need: "YYYY-MM-DD" }`. */
export const OFFERED_KEY = "eris-access-offered";

const BLOCKED: ReadonlySet<SystemAccessState> = new Set(["denied", "restricted"]);

export interface Needed {
  feature: Feature;
  needs: SystemNeed[];
}

/** What a failed command rests on, by its family; undefined for one that rests on none. */
export function needsOf(command: string): Needed | undefined {
  if (/^(endue|desk)\.computer\.look$|screenshot/.test(command))
    return { feature: "sees", needs: ["screenRecording"] };
  if (/^(endue|desk)\.computer\./.test(command))
    return { feature: "computer", needs: ["accessibility", "screenRecording"] };
  if (/^desk\.reminders\./.test(command)) return { feature: "reminders", needs: ["reminders"] };
  if (/^(endue|desk)\.calendar\./.test(command))
    return { feature: "calendar", needs: ["calendar"] };
  if (/^desk\.contacts\./.test(command)) return { feature: "contacts", needs: ["contacts"] };
  // The desk's own scripts for macOS apps (ADR 0761): Apple Events to each app.
  if (/^desk\.(safari|apple-mail|apple-notes)\./.test(command))
    return { feature: "automation", needs: ["automation"] };
  return undefined;
}

/** Her line, in `lang`. */
export function accessOfferLine(lang: Language, feature: Feature, need: SystemNeed): string {
  return erisText(lang, "access.offer", {
    feature: erisText(lang, `feature.${feature}`),
    need: erisText(lang, `need.${need}`),
  });
}

const dayOf = (ms: number) => {
  const at = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;

export interface AccessOfferOptions {
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

export function mountAccessOffer(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  options: AccessOfferOptions = {},
): () => void {
  const { store } = ctx;
  const storage = ctx.bridge.storage;
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(
    () => mannerOf(store.get()).voice,
    options.speak ?? replyVoice(ctx.bridge.voice),
  );
  /** Per turn, what its first failed command rested on. */
  const failed = new Map<string, Needed>();

  const offer = async (found: Needed) => {
    const { needs } = await core.call("system.access", {});
    const state = new Map(needs.map((n) => [n.need, n.state]));
    const need = found.needs.find((n) => BLOCKED.has(state.get(n) ?? "unsupported"));
    if (!need) return;
    const day = dayOf(ctx.wall());
    const offered = (await storage.get<Record<string, string>>(OFFERED_KEY)) ?? {};
    if (offered[need] === day) return;
    await storage.set(OFFERED_KEY, { ...offered, [need]: day });
    const line = accessOfferLine(lang(), found.feature, need);
    ctx.eris.say(line);
    aloud(line, lang());
    offersFor(store).ask({
      id: `access.${need}`,
      until: ctx.wall() + OFFER_MS,
      yes: () => core.call("system.accessOpen", { need }),
    });
  };

  const off = core.onEvent((event: BridgeEvent) => {
    if (event.event !== "brain.turn") return;
    const { turnId, kind, tool } = event.data;
    if (kind === "tool-result" && tool?.ok === false && !failed.has(turnId)) {
      const found = needsOf(tool.command);
      if (found) failed.set(turnId, found);
    } else if (kind === "completed" || kind === "error") {
      const found = failed.get(turnId);
      failed.delete(turnId);
      if (found) void offer(found).catch(() => {});
    }
  });
  return () => {
    off();
    failed.clear();
  };
}
