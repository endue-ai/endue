/**
 * What goes to the person's paired chat (ADR 0960): her messages in the order she says them, a long
 * one in parts, changes of what she already sent, and that she writes. A message that could not go
 * answers undefined and nothing else: the desk goes on without the chat. A replay's video takes a
 * while to make and send, so the messages after it do not wait for it.
 */
import type { BridgeClient, MessengerChoice, MessengerPicture } from "@endue-ai/bridge";

/** The most of a message sent at once: the messenger takes 4,096 with their markup. */
export const PART_MAX = 3400;
/** The most parts of one answer; the rest stays at the desk. */
export const PARTS_MAX = 4;

export interface Extra {
  picture?: MessengerPicture;
  choices?: MessengerChoice[];
  /** It arrives without a sound. */
  quiet?: boolean;
}

export interface Chat {
  /** Her words; the number of the last message they took, undefined when it did not go. */
  send(text: string, extra?: Extra): Promise<number | undefined>;
  /** The replay of turn `turnId` as a video under `text`; whether it went. */
  film(text: string, turnId: string): Promise<boolean>;
  /** Other words, or only other buttons, on her message `id`; no `choices` takes them away. */
  edit(id: number, change: { text?: string; choices?: MessengerChoice[] }): Promise<void>;
  typing(): void;
}

/** What the chat draws of an answer's Markdown: bold and code stay, a heading is bold, a link says
 * where it leads, and a list's mark is a dot. */
export function plainly(text: string): string {
  return text
    .replace(
      /^#{1,6}[ \t]+(.+?)[ \t]*#*$/gmu,
      (_, title: string) => `**${title.replaceAll("**", "")}**`,
    )
    .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gu, (_, name: string, url: string) =>
      name === url ? url : `${name} (${url})`,
    )
    .replace(/^([ \t]*)[-*+][ \t]+/gmu, "$1• ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/** `text` in parts of at most `max`, cut where a paragraph, a line, a sentence or a word ends. */
export function partsOf(text: string, max = PART_MAX): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    const ends = ["\n\n", "\n", ". ", "。", " "].map((end) => {
      const at = head.lastIndexOf(end);
      return at < max / 2 ? 0 : at + end.length;
    });
    let at = ends.find((end) => end > 0) ?? max;
    // Never between the two halves of one letter.
    if (/[\uD800-\uDBFF]/u.test(rest.charAt(at - 1))) at -= 1;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  if (parts.length <= PARTS_MAX) return parts;
  const kept = parts.slice(0, PARTS_MAX);
  return [...kept.slice(0, -1), `${kept.at(-1)} …`];
}

export function chatOf(core: Pick<BridgeClient, "call">): Chat {
  let last: Promise<unknown> = Promise.resolve();
  /** `run` once everything before it went, or did not. */
  const after = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next;
  };
  return {
    send: (text, extra = {}) =>
      after(async () => {
        const parts = partsOf(text);
        let id: number | undefined;
        for (const [i, part] of parts.entries()) {
          const whole = i === parts.length - 1 ? extra : extra.quiet ? { quiet: true } : {};
          id = (await core.call("messenger.send", { text: part, ...whole })).messageId;
        }
        return id;
      }).catch(() => undefined),
    film: (text, turnId) =>
      core.call("messenger.send", { text, film: { turnId } }).then(
        () => true,
        () => false,
      ),
    edit: (id, change) =>
      after(() => core.call("messenger.edit", { messageId: id, ...change })).then(
        () => {},
        () => {},
      ),
    typing: () => void core.call("messenger.typing", {}).catch(() => {}),
  };
}
