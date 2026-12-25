/**
 * What just happened, said for a moment at the page's corner (ADR 0956): what the person did went
 * through, with the way to take it back; it failed, with the way to try again; or it still runs. An app
 * with a line for such words at its foot (`.desk-status-line`) says it there instead.
 */
import { DeskToast } from "../elements/toast";
import { make } from "./make";

export interface ToastOptions {
  /** How it stands: it went through, it failed, or it still runs. Plain words when left out. */
  tone?: "success" | "error" | "working";
  /** A second line: why, or what is left as it was. */
  detail?: string;
  /** The one thing to do about it: "Undo", "Try again". It closes the toast. */
  action?: { label: string; run: () => void };
  /**
   * How long it stays, in ms; 0 is until it is closed. 5 s when left out, 8 s with an action to reach,
   * and a failure or what still runs stays.
   */
  duration?: number;
}

export interface Toast {
  /** Says something else in its place: how what still ran has ended. */
  update(message: string, options?: ToastOptions): void;
  close(): void;
}

const STAYS = 5000;
const STAYS_TO_PRESS = 8000;
/** No more than these are read; the oldest gives way, a failure last. */
const MOST = 3;

/** Shows `message` over whatever else there. The same words said again are one toast. */
export function toast(message: string, options: ToastOptions = {}): Toast {
  if (!customElements.get("desk-toast")) customElements.define("desk-toast", DeskToast);
  const stack = stackOf(document);
  const shown = () => [...stack.children] as DeskToast[];
  const same = shown().find(
    (one) => one.dataset.said === message && one.getAttribute("tone") === (options.tone ?? null),
  );
  const element = same ?? (document.createElement("desk-toast") as DeskToast);
  if (!same) {
    stack.append(element);
    element.addEventListener("close", () => element.remove());
    const old = shown().slice(0, -1);
    if (old.length >= MOST)
      (old.find((one) => one.getAttribute("tone") !== "error") ?? old[0])?.close();
  }
  const say = (words: string, { tone, detail, action, duration }: ToastOptions) => {
    // Closed while it ran, it comes back only to say that it failed.
    if (!element.isConnected) {
      if (tone !== "error") return;
      stackOf(document).append(element);
    }
    element.dataset.said = words;
    if (tone) element.setAttribute("tone", tone);
    else element.removeAttribute("tone");
    element.replaceChildren(words);
    if (detail) element.append(make(document, "span", { slot: "detail" }, detail));
    if (action) {
      const look = { class: "desk-btn is-xs", type: "button", slot: "action" };
      const button = make(document, "button", look, action.label);
      button.addEventListener("click", () => {
        element.close();
        action.run();
      });
      element.append(button);
    }
    const stays = tone === "error" || tone === "working" ? 0 : action ? STAYS_TO_PRESS : STAYS;
    element.show(undefined, { duration: duration ?? stays });
  };
  say(message, options);
  return { update: (words, next = {}) => say(words, next), close: () => element.close() };
}

/** The page's one stack, over a dialog that is open and inside it: what is outside one is out of reach. */
function stackOf(doc: Document): HTMLElement {
  const found = doc.querySelector<HTMLElement>(".desk-toasts");
  const stack = found ?? make(doc, "div", { class: "desk-toasts", "aria-live": "polite" });
  const floats = typeof stack.showPopover === "function";
  const over = floats ? [...doc.querySelectorAll("dialog:modal")].at(-1) : undefined;
  const place = over ?? doc.body;
  if (stack.parentNode === place) return stack;
  const put = (where: Element) => {
    where.append(stack);
    if (!floats) return;
    stack.popover = "manual";
    stack.showPopover();
  };
  put(place);
  over?.addEventListener("close", () => put(doc.body), { once: true });
  return stack;
}
