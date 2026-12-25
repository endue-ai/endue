// "Check now" on the Computer page (ADR 0900): the core tries what Eris needs one after another
// (computer.check), and the page itself types into its own field through the system, which only it
// can see arrive. Each row says what works, how long it took, and what to do where it does not.
import { took } from "./times.js";

/** What is typed: letters of two scripts and a number, so an input method that gets in the way shows. */
export const TYPED = "endue 확인 123";
/** How long the letters may take to arrive, and how often the field is read. */
const ARRIVES = 2_000;
const LOOK = 50;

/**
 * @typedef {{ check: string, ok: boolean, ms: number, count?: number, error?: string }} Item
 * @typedef {{ show(): boolean, read(): string, hide(): void }} Field  the page's own field: `show`
 *   says whether it has the keys now
 * @typedef {import("./words.js").Say} Say
 */

/** Each check's name, and what to do when it fails. */
const WORDS = /** @type {Record<string, [string, string]>} */ ({
  accessibility: ["perm.accessibility", "check.fixPermission"],
  "screen-recording": ["perm.screenRecording", "check.fixPermission"],
  displays: ["check.displays", "check.fixDisplays"],
  pictures: ["check.pictures", "check.fixPictures"],
  windows: ["check.windows", "check.fixWindows"],
  controls: ["check.controls", "check.fixControls"],
  pointer: ["check.pointer", "check.fixPointer"],
  typing: ["check.typing", "check.fixTyping"],
});

/**
 * Type into `field` through `type` and see the letters arrive. Nothing is typed unless the field has
 * the keys: the letters would go to whatever has them.
 * @param {Field} field
 * @param {(text: string) => Promise<unknown>} type
 * @param {{ now?: () => number, wait?: (ms: number) => Promise<unknown> }} [clock]
 * @returns {Promise<Item>}
 */
export async function typing(field, type, clock = {}) {
  const now = clock.now ?? (() => performance.now());
  const wait = clock.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const start = now();
  const ended = (/** @type {boolean} */ ok, /** @type {string} */ error = "") => ({
    check: "typing",
    ok,
    ms: Math.round(now() - start),
    ...(error ? { error } : {}),
  });
  try {
    if (!field.show()) return ended(false);
    await type(TYPED);
    while (field.read() !== TYPED && now() - start < ARRIVES) await wait(LOOK);
    return ended(field.read() === TYPED);
  } catch (error) {
    return ended(false, error instanceof Error ? error.message : String(error));
  } finally {
    field.hide();
  }
}

/** What a row says of `item`: its name, what was found or what to do, and how it went. */
export function worded(
  /** @type {Item} */ item,
  /** @type {Say} */ t,
  /** @type {string} */ language,
) {
  const [name, fix] = WORDS[item.check] ?? [item.check, ""];
  const found = item.count === undefined ? "" : t("check.found", { count: item.count });
  const said = item.error ? t("check.said", { error: item.error }) : "";
  return {
    name: WORDS[item.check] ? t(name) : name,
    detail: item.ok ? found : [fix && t(fix), said].filter(Boolean).join(" "),
    state: t(item.ok ? "check.ok" : "check.bad"),
    took: took(item.ms, language),
  };
}
