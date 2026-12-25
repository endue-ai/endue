import { iconPicture } from "../icon-picture";
import { activeIn, Base, element, reflect, shadow } from "./base";
import { followLanguage, uiWord } from "./words";

const DURATION = 5000;

const css = `
:host {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: var(--desk-z-toast, 1002);
  display: none;
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  max-width: min(420px, calc(100vw - 32px));
  padding: 10px 10px 10px 16px;
  border: 1px solid var(--desk-toast-border);
  border-radius: var(--desk-toast-radius);
  background: var(--desk-toast-bg);
  color: var(--desk-toast-fg);
  font: inherit;
  font-size: var(--desk-text-sm);
  box-shadow: var(--desk-toast-shadow);
}
:host([open]) {
  display: flex;
}
:host([tone="error"]) {
  border-color: var(--desk-danger-border);
}
.icon {
  display: inline-flex;
  flex: none;
}
.icon:empty {
  display: none;
}
:host([tone="error"]) .icon {
  color: var(--desk-danger-text);
}
:host([tone="success"]) .icon {
  color: var(--desk-success-text);
}
.ring {
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid currentcolor;
  border-block-start-color: transparent;
  border-radius: var(--desk-radius-full);
  forced-color-adjust: none;
}
@media (prefers-reduced-motion: no-preference) {
  .ring {
    animation: turn calc(var(--desk-motion-slow) * 1.5) linear infinite;
  }
}
@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}
.words {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
::slotted([slot="detail"]) {
  display: block;
  font-size: var(--desk-text-xs);
  opacity: 0.8;
}
button {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--desk-icon-button-radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
}
button:hover {
  background: var(--desk-icon-button-hover-bg);
}
button:focus-visible {
  outline: var(--desk-focus-width) solid var(--desk-ring);
  outline-offset: 1px;
}
:host([hidden]) {
  display: none;
}
`;

/** What stands before the words: a failure, what went through, and what still runs. */
const ICONS = { error: "alert", success: "check" } as const;

/**
 * `<desk-toast>`: a short message in the corner, announced politely (`role="status"`), or at once
 * for `tone="error"` (`role="alert"`), whose icon and edge have the tone while its words stay plain
 * (ADR 0943). `tone="success"` has a check and `tone="working"` a ring that turns. A second line has
 * `slot="detail"`, and a button for the one thing to do about it `slot="action"`. It never takes focus;
 * closed from inside, it gives the focus back. `show(message, { duration })` opens it
 * and closes it after `duration` ms (5000; 0 keeps it), waiting while the pointer or focus is
 * inside. Its dismiss button (`dismiss-label`, default "Dismiss") and Escape inside close it; closing
 * fires `close`. `toast()` stacks them (ADR 0956).
 */
export class DeskToast extends Base {
  static readonly styles = css;
  static readonly observedAttributes = ["open", "tone", "dismiss-label"];
  readonly #dismiss = element("button", {
    type: "button",
    part: "dismiss",
    "aria-label": "Dismiss",
  });
  readonly #icon = element("span", { class: "icon", part: "icon" });
  #duration = DURATION;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #hovered = false;
  #focused = false;
  /** What had the focus before it came in here. */
  #before: HTMLElement | null = null;

  constructor() {
    super();
    const words = element("div", { class: "words" });
    const message = element("span", { class: "message", part: "message" });
    message.append(element("slot"));
    words.append(message, element("slot", { name: "detail" }));
    this.#dismiss.append(iconPicture("close", 14));
    this.#dismiss.addEventListener("click", () => this.close());
    shadow(this, css, [this.#icon, words, element("slot", { name: "action" }), this.#dismiss]);
    followLanguage(this, () => this.#name());
    this.addEventListener("keydown", this.#onKeyDown);
    this.addEventListener("pointerenter", () => this.#hold("pointer", true));
    this.addEventListener("pointerleave", () => this.#hold("pointer", false));
    this.addEventListener("focusin", this.#onFocusIn);
    this.addEventListener("focusout", this.#onFocusOut);
  }

  get open(): boolean {
    return this.hasAttribute("open");
  }

  set open(value: boolean) {
    this.toggleAttribute("open", value);
  }

  /** Open with `message` (or the current content) for `duration` ms. */
  show(message?: string, options: { duration?: number } = {}): void {
    if (message !== undefined) this.textContent = message;
    this.#duration = options.duration ?? DURATION;
    if (this.open) this.#arm();
    else this.open = true;
  }

  close(): void {
    this.open = false;
  }

  connectedCallback(): void {
    this.#tone();
    // The page's language is known once the toast is in it.
    this.#name();
    if (this.open) this.#arm();
  }

  /** The dismiss button's name: the app's, or the element's own in the page's language. */
  #name(): void {
    const own = this.getAttribute("dismiss-label");
    this.#dismiss.setAttribute("aria-label", own ?? uiWord(this, "dismiss"));
  }

  disconnectedCallback(): void {
    clearTimeout(this.#timer);
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    if (name === "tone") this.#tone();
    else if (name === "dismiss-label") this.#name();
    else if ((old === null) !== (value === null)) {
      if (value !== null) {
        this.#arm();
        return;
      }
      clearTimeout(this.#timer);
      if (this.contains(activeIn(this))) this.#before?.focus();
      this.#before = null;
      this.dispatchEvent(new Event("close"));
    }
  }

  /** Its icon, and how a reader is told of it. */
  #tone(): void {
    const tone = this.getAttribute("tone");
    const icon = ICONS[tone as keyof typeof ICONS];
    this.#icon.replaceChildren(
      ...(icon ? [iconPicture(icon)] : []),
      ...(tone === "working" ? [element("span", { class: "ring" })] : []),
    );
    // In a stack the stack says what is new: a status that comes with its words is often not read.
    const told = this.parentElement?.hasAttribute("aria-live");
    reflect(this, "role", tone === "error" ? "alert" : told ? null : "status");
  }

  #arm(): void {
    clearTimeout(this.#timer);
    if (!this.open || this.#duration <= 0 || this.#hovered || this.#focused) return;
    this.#timer = setTimeout(() => this.close(), this.#duration);
  }

  #hold(by: "pointer" | "focus", on: boolean): void {
    if (by === "pointer") this.#hovered = on;
    else this.#focused = on;
    this.#arm();
  }

  #onFocusIn = (event: FocusEvent): void => {
    const from = event.relatedTarget as HTMLElement | null;
    if (from && from !== this && !this.contains(from)) this.#before = from;
    this.#hold("focus", true);
  };

  #onFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget as Node | null;
    if (next && (next === this || this.contains(next))) return;
    this.#hold("focus", false);
  };

  #onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.open) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };
}
