// Talking to Eris: what the person types rises into her centre and is absorbed, and the brain's
// answer comes back as soul text under her, word by word while it streams (brain.say, brain.turn).
// A long answer is read in the history alone, so it is never shown twice (#161, finding 12); Stop,
// or Escape in the field, stops her turn in the core (brain.stop) and ends the wait for it. The
// history is the conversation she goes on in as the core keeps it (recall, ADR 0575).

import { createContext } from "./context.js";
import { createConversation } from "./conversation.js";
import { messagesOf } from "./lines.js";
import { t } from "./say.js";
import { leave, renderLine, wordsFromText } from "./soul-text.js";
import { conversationsOf } from "./store.js";

const CONVERSE = { permission: "brain:converse" };
/** The smallest gap between two words appearing, when deltas arrive faster than that. */
const WORD_GAP = 90;
/** An answer longer than this, or of more than one line, is read in the history alone. */
export const SOUL_CHARS = 120;

/** The words of `text` that are complete: all of them once the answer is final. */
export function completeWords(text, final) {
  const words = text.split(/\s+/).filter(Boolean);
  return final || /\s$/.test(text) ? words : words.slice(0, -1);
}

export class Talk {
  #doc;
  #bridge;
  #timeline;
  #show;
  #style;
  #reduced;
  #turn = null;
  #busy = false;
  #line = null;
  #notice = null;
  #text = "";
  #shown = 0;
  #nextAt = 0;
  #index = 100;
  #conversation;
  #store;
  #context;
  #question = "";
  /** The answer outgrew soul text: the history alone shows the rest. */
  #long = false;
  /** Turns the person stopped: what they still send is dropped. */
  #stopped = new Set();
  /** Counts sends and stops, so a send's late turn id after a Stop is known as stopped. */
  #ticket = 0;
  /** Counts reads of the store, so an older one never replaces what a newer one or a turn shows. */
  #recalls = 0;

  /** `show(pose)` switches Eris's pose; `style` is the soul text style. */
  constructor({ doc, bridge, timeline, show, style, reduced, commands, state }) {
    this.#doc = doc;
    this.#bridge = bridge;
    this.#timeline = timeline;
    this.#show = show;
    this.#style = style;
    this.#reduced = reduced;
    this.#conversation = createConversation(doc, state);
    this.#context = createContext(doc, bridge, commands);
    this.#store = conversationsOf(bridge);
  }

  /**
   * Show the conversation she goes on in as the core keeps it: what any face of hers heard and
   * said, after a reload too. While a turn of this page's own streams, what it shows stays.
   */
  async recall() {
    if (this.#busy) return;
    const mine = ++this.#recalls;
    const found = await this.#store.current().catch(() => undefined);
    if (found === undefined || mine !== this.#recalls || this.#busy) return;
    this.#conversation.show(found ? messagesOf(found.lines ?? []) : []);
  }

  /** The desk's language changed: the history's names are worded again. */
  words() {
    this.#conversation.words();
  }

  start() {
    this.#el("say").addEventListener("submit", (event) => {
      event.preventDefault();
      void this.send(this.#el("say-text").value);
    });
    this.#el("stop").addEventListener("click", () => this.stop());
    this.#el("say-text").addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !this.#busy) return;
      event.preventDefault();
      this.stop();
    });
    this.#bridge.onEvent((event) => this.#onEvent(event));
  }

  /**
   * Stop her turn: the core stops it (brain.stop), what came stays, marked stopped, and the field
   * is free again. A turn the desk has not named yet is stopped once its id arrives.
   */
  stop() {
    if (!this.#busy) return;
    this.#ticket += 1;
    if (this.#turn !== null) {
      this.#stopped.add(this.#turn);
      this.#halt(this.#turn);
    }
    this.#turn = null;
    this.#conversation.notice(t("talk.stopped"), true);
    this.#drop(this.#line);
    this.#drop(this.#notice);
    this.#line = null;
    this.#notice = null;
    this.#announce(t("talk.stopped"));
    this.#show("idle");
    this.#setBusy(false);
    this.#el("say-text").focus();
  }

  async send(value) {
    const text = value.trim();
    if (!text || this.#busy) return;
    this.#question = text;
    this.#recalls += 1;
    this.#conversation.begin(text, this.#context.names());
    // What the person attached goes with the line by path: the core reads it (ED-35, ADR 0485).
    const attachments = this.#context.take();
    this.#setBusy(true);
    this.#turn = null;
    this.#el("say-text").value = "";
    this.#rise(text);
    this.#show("thinking");
    const ticket = ++this.#ticket;
    try {
      const params = { text, scope: CONVERSE, ...(attachments.length ? { attachments } : {}) };
      const { turnId } = await this.#bridge.call("brain.say", params);
      if (ticket !== this.#ticket) {
        // Stopped before the desk named the turn: it stops now, unless Stop already reached it.
        if (!this.#stopped.has(turnId)) {
          this.#stopped.add(turnId);
          this.#halt(turnId);
        }
        if (this.#turn === turnId) this.#turn = null;
        return;
      }
      this.#turn ??= turnId;
    } catch {
      // A send that failed keeps what went with it, for the next try.
      this.#context.restore(attachments);
      if (ticket === this.#ticket) this.#fail(t("talk.failed"));
    }
  }

  /** Ask the core to stop the turn; one that already ended answers stopped: false. */
  #halt(turnId) {
    void this.#bridge.call("brain.stop", { turnId, scope: CONVERSE }).catch(() => {});
  }

  /** Whether the answer is too long for soul text: then it leaves, and the history shows it. */
  #outgrown() {
    if (this.#long) return true;
    const text = this.#text.trim();
    if (text.length <= SOUL_CHARS && !text.includes("\n")) return false;
    this.#long = true;
    this.#drop(this.#line);
    this.#line = null;
    return true;
  }

  #onEvent(event) {
    if (event.event !== "brain.turn" || !this.#busy) return;
    const { turnId, kind, text } = event.data;
    if (this.#stopped.has(turnId)) return;
    // Desk sends an app only its own turns, so an event before the answer is for this one.
    if (this.#turn === null && this.#busy) this.#turn = turnId;
    if (turnId !== this.#turn) return;
    switch (kind) {
      case "started":
        this.#show("thinking");
        this.#begin();
        break;
      case "delta":
        if (!this.#line && !this.#long) this.#begin();
        this.#text += text ?? "";
        this.#write(false);
        this.#conversation.answer(this.#text);
        break;
      case "completed":
        this.#write(true);
        this.#announce(this.#text.trim());
        this.#conversation.answer(this.#text, true);
        this.#show("done");
        this.#setBusy(false);
        this.#timeline.at(this.#timeline.time + 1200, () => {
          if (!this.#busy) this.#show("idle");
        });
        break;
      case "offline":
        this.#show("heads-up");
        this.#notice = this.#say(text ?? "");
        this.#conversation.notice(text ?? t("talk.offline"));
        break;
      case "online":
        this.#drop(this.#notice);
        this.#notice = null;
        this.#show("thinking");
        break;
      case "error":
        this.#fail(text ?? t("talk.failed"));
        break;
    }
  }

  /** A new answer line; the previous answer and any notice leave. */
  #begin() {
    this.#drop(this.#line);
    this.#drop(this.#notice);
    this.#notice = null;
    this.#index += 1;
    this.#line = renderLine(
      this.#doc,
      this.#timeline,
      { index: this.#index, words: [], out: null },
      this.#style,
    );
    this.#el("answer").append(this.#line);
    this.#text = "";
    this.#shown = 0;
    this.#long = false;
    this.#nextAt = this.#timeline.time;
  }

  /** Put the words that are complete so far on screen, each condensing as it arrives. */
  #write(final) {
    if (this.#outgrown()) return;
    const fresh = completeWords(this.#text, final).slice(this.#shown);
    if (fresh.length === 0) return;
    let at = Math.max(this.#timeline.time, this.#nextAt);
    const words = fresh.map((t) => {
      const word = { t, at };
      at += WORD_GAP;
      return word;
    });
    this.#nextAt = at;
    const piece = renderLine(
      this.#doc,
      this.#timeline,
      { index: this.#index, words, out: null },
      this.#style,
    );
    const row = this.#line.querySelector(".line");
    for (const word of [...piece.querySelectorAll(".word")]) row.append(word);
    this.#shown += fresh.length;
  }

  /** A sentence of Eris's own (offline, read-only, failure) that stays until the next answer. */
  #say(text) {
    const now = this.#timeline.time;
    const words = wordsFromText(text, now, Math.min(1600, Math.max(400, text.length * 45)));
    this.#index += 1;
    const line = renderLine(
      this.#doc,
      this.#timeline,
      { index: this.#index, words, out: null },
      this.#style,
    );
    this.#el("answer").append(line);
    this.#announce(text);
    return line;
  }

  #fail(text) {
    this.#conversation.notice(text, true);
    if (!this.#el("say-text").value) this.#el("say-text").value = this.#question;
    this.#drop(this.#line);
    this.#drop(this.#notice);
    this.#line = null;
    this.#notice = this.#say(text);
    this.#show("oops");
    this.#setBusy(false);
  }

  #drop(element) {
    if (!element) return;
    const now = this.#timeline.time;
    leave(this.#timeline, element, now, this.#reduced);
    this.#timeline.at(now + 1150, () => element.remove());
  }

  /** The words rise from the input into Eris's centre and are absorbed there. */
  #rise(text) {
    const pose = this.#el("pose").getBoundingClientRect();
    const input = this.#el("say-text").getBoundingClientRect();
    // #root holds the rise; the tabs above it move its top down the page.
    const centre = pose.top + pose.height / 2 - this.#el("root").getBoundingClientRect().top;
    const rise = this.#doc.createElement("div");
    rise.className = "user-rise";
    rise.setAttribute("aria-hidden", "true");
    rise.textContent = text.length > 60 ? `${text.slice(0, 57)}...` : text;
    rise.style.top = `${centre}px`;
    this.#el("root").append(rise);
    const from = Math.max(0, input.top - this.#el("root").getBoundingClientRect().top - centre);
    const frames = this.#reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { offset: 0, opacity: 0, transform: `translate(-50%, ${from}px)` },
          { offset: 0.12, opacity: 1, transform: `translate(-50%, ${from * 0.95}px)` },
          {
            offset: 0.7,
            opacity: 0.9,
            filter: "blur(0px)",
            transform: "translate(-50%, 8px) scale(0.7)",
          },
          {
            offset: 1,
            opacity: 0,
            filter: "blur(6px)",
            transform: "translate(-50%, -50%) scale(0.3)",
          },
        ];
    const now = this.#timeline.time;
    this.#timeline.add(
      rise.animate(frames, {
        delay: now,
        duration: this.#reduced ? 300 : 1400,
        easing: "cubic-bezier(.4,0,.2,1)",
        fill: "both",
      }),
    );
    this.#timeline.at(now + 1500, () => rise.remove());
  }

  #announce(text) {
    if (!text) return;
    const live = this.#el("live");
    const sentence = this.#doc.createElement("p");
    sentence.textContent = text;
    live.append(sentence);
    while (live.childElementCount > 10) live.firstElementChild.remove();
  }

  #setBusy(busy) {
    this.#busy = busy;
    for (const button of this.#el("say").querySelectorAll("button")) button.disabled = busy;
    // While she answers, Stop takes Send's place.
    const stop = this.#el("stop");
    stop.hidden = !busy;
    stop.disabled = !busy;
    this.#el("say").querySelector(".send").hidden = busy;
  }

  #el(id) {
    return this.#doc.getElementById(id);
  }
}
