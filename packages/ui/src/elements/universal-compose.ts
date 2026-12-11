// The composer under a chat or agent view: a text field and Send. Enter sends, Shift+Enter breaks the
// line, and a send the page does not cancel clears the field.

import { element } from "./base";
import type { DeskUniversalSendDetail } from "./universal-head";

export class Composer {
  readonly node = element("div", { class: "compose", part: "compose" });
  readonly #input = element("textarea", { rows: "2" }) as HTMLTextAreaElement;
  readonly #send = element("button", { type: "button", class: "send" });

  constructor(host: HTMLElement) {
    this.#input.value = "";
    this.node.append(this.#input, this.#send);
    this.#input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      this.#sendFrom(host);
    });
    this.#send.addEventListener("click", () => this.#sendFrom(host));
  }

  get draft(): string {
    return String(this.#input.value ?? "");
  }

  set draft(text: string) {
    this.#input.value = text;
  }

  /** Shown or hidden, with the words of the host's language. */
  update(shown: boolean, send: string, hint: string): void {
    this.node.hidden = !shown;
    this.#send.textContent = send;
    this.#input.setAttribute("placeholder", hint);
    this.#input.setAttribute("aria-label", hint);
  }

  #sendFrom(host: HTMLElement): void {
    const text = this.draft.trim();
    if (!text) return;
    const detail: DeskUniversalSendDetail = { text };
    const event = new CustomEvent("desk-send", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail,
    });
    if (host.dispatchEvent(event)) this.#input.value = "";
  }
}
