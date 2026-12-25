// The phone page (ADR 0645): talk and type to Eris away from the desk. Her questions come first, a
// tier 3 one with its number to type (ADR 0646); what else waits on the person is listed under them,
// with a line saying to answer Eris in words; her answers and what she says first while the person
// is away stream in under the person's lines and are read aloud when the phone can and the person
// wants it. The page has no
// microphone of its own (it is not a secure context): the keyboard's dictation speaks for it.

import { createApi, deviceName, Unpaired } from "./api.js";
import { languageOf, wordOf } from "./words.js";

const SPEAK_KEPT = "endue.phone.speak";
const RETRY_MS = [1000, 2000, 5000, 10000, 20000];

/** An element with attributes and children; text is always text. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === undefined || value === null) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children) node.append(child);
  return node;
}

/** Who asks, as a person reads it: `agent:eris` is Eris, an app is its last name. */
function whoOf(who) {
  const name = String(who ?? "").replace(/^agent:/, "");
  if (name === "eris") return "Eris";
  return name.split(".").pop() || name;
}

/** One waiting item in words. */
export function waitingText(lang, item) {
  const what = item.target ? `${item.what} · ${item.target}` : item.what;
  return wordOf(lang, item.kind, { who: whoOf(item.who), what });
}

/**
 * The page in `root`, over `api`; `speech` is speechSynthesis where the phone has it. Returns
 * what the boot and the tests drive: `heard(frame)` for each frame of the stream, `state(name)`.
 */
export function mountPhone(root, { api, speech, storage, lang: first }) {
  let lang = languageOf(first);
  let speak = storage?.getItem(SPEAK_KEPT) !== "off";
  const turns = new Map();
  let running = null;

  const status = el("p", { class: "phone-status desk-muted", role: "status" });
  const star = el("span", { class: "desk-star is-small", "data-working": "true", hidden: true });
  const speakButton = el("button", { class: "desk-btn desk-btn-quiet", type: "button" });
  const bar = el(
    "header",
    { class: "desk-bar" },
    star,
    el("h1", { class: "desk-bar-title" }, "Eris"),
    el("span", { class: "desk-bar-spacer" }),
    speakButton,
  );
  const asksTitle = el("h2", { class: "desk-list-title" });
  const asksList = el("ul", { class: "desk-list" });
  const asks = el(
    "section",
    { class: "desk-callout phone-asks", "data-tone": "warning", hidden: true },
    asksTitle,
    asksList,
  );
  const waitingTitle = el("h2", { class: "desk-list-title" });
  const waitingList = el("ul", { class: "desk-list" });
  const waitingHint = el("p", { class: "desk-muted phone-hint" });
  const waiting = el(
    "section",
    { class: "desk-callout phone-waiting", "data-tone": "warning", hidden: true },
    waitingTitle,
    waitingList,
    waitingHint,
  );
  const thread = el("ol", { class: "desk-thread phone-thread", "aria-live": "polite" });
  const field = el("textarea", { rows: "2", name: "line" });
  const send = el("button", { class: "desk-btn desk-btn-primary", type: "submit" });
  const stop = el("button", { class: "desk-btn", type: "button", hidden: true });
  const form = el(
    "form",
    { class: "desk-composer phone-composer" },
    field,
    el("div", { class: "phone-actions" }, stop, send),
  );
  const unpairedTitle = el("p", { class: "desk-empty-title" });
  const unpairedHint = el("p", {});
  const unpaired = el(
    "section",
    { class: "desk-empty", hidden: true },
    unpairedTitle,
    unpairedHint,
  );
  root.replaceChildren(bar, status, asks, waiting, thread, form, unpaired);

  let shown = "connecting";
  const label = () => {
    status.textContent = wordOf(lang, shown);
    speakButton.textContent = wordOf(lang, speak ? "speakOn" : "speakOff");
    speakButton.setAttribute("aria-pressed", String(speak));
    field.setAttribute("placeholder", wordOf(lang, "placeholder"));
    field.setAttribute("aria-label", wordOf(lang, "label"));
    send.textContent = wordOf(lang, "send");
    stop.textContent = wordOf(lang, "stop");
    waitingHint.textContent = wordOf(lang, "answerHint");
    unpairedTitle.textContent = wordOf(lang, "unpaired");
    unpairedHint.textContent = wordOf(lang, "unpairedHint");
  };
  const state = (name) => {
    shown = name;
    const out = name === "unpaired";
    unpaired.hidden = !out;
    form.hidden = out;
    thread.hidden = out;
    if (out) {
      waiting.hidden = true;
      asks.hidden = true;
    }
    label();
  };

  const line = (who, text, turn) => {
    const item =
      who === "me"
        ? el("li", { class: "desk-bubble", "data-who": "me" }, text)
        : el("li", { class: "phone-eris", "data-who": "eris" }, text);
    if (turn && who !== "me") turns.set(turn, item);
    thread.append(item);
    item.scrollIntoView?.({ block: "end" });
    return item;
  };
  const working = (turn) => {
    running = turn;
    star.hidden = !turn;
    stop.hidden = !turn;
    if (turn) status.textContent = wordOf(lang, "working");
    else label();
  };
  const read = (text) => {
    if (!speak || !speech || !text) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = {
      ko: "ko-KR",
      en: "en-US",
      ja: "ja-JP",
      zh: "zh-CN",
      fr: "fr-FR",
      de: "de-DE",
    }[lang];
    speech.cancel();
    speech.speak(utterance);
  };
  let lastWaiting = [];
  let lastAsks = [];
  // What waits, less what she asks about already.
  const list = () => {
    const asked = new Set(lastAsks.map((a) => a.id));
    const items = lastWaiting.filter((item) => !asked.has(item.id));
    waiting.hidden = items.length === 0;
    waitingTitle.textContent = wordOf(lang, "waiting", { n: items.length });
    waitingList.replaceChildren(
      ...items.map((item) =>
        el("li", { class: "desk-list-row", "data-waiting": item.id }, waitingText(lang, item)),
      ),
    );
  };
  const ask = (item) => {
    const code = item.tier === 3 ? item.code : undefined;
    const hint = code ? wordOf(lang, "askCode", { code }) : wordOf(lang, "askYes");
    return el(
      "li",
      { class: "desk-list-row phone-ask", "data-ask": item.id },
      el(
        "p",
        { class: "phone-ask-line" },
        ...(code ? [el("kbd", { class: "desk-kbd is-hot" }, String(code)), " "] : []),
        item.line,
      ),
      el("p", { class: "desk-muted phone-hint" }, hint),
    );
  };
  const questions = (items) => {
    lastAsks = items;
    asks.hidden = items.length === 0;
    asksTitle.textContent = wordOf(lang, "asks", { n: items.length });
    asksList.replaceChildren(...items.map(ask));
    list();
  };

  const heard = (frame) => {
    if (frame.type === "hello") {
      if (frame.lang) lang = languageOf(frame.lang);
      thread.replaceChildren();
      turns.clear();
      for (const kept of frame.lines ?? []) line(kept.who, kept.text, kept.turn);
      lastWaiting = frame.waiting ?? [];
      questions(frame.asks ?? []);
      state("open");
    } else if (frame.type === "waiting") {
      lastWaiting = frame.items ?? [];
      list();
    } else if (frame.type === "asks") {
      questions(frame.items ?? []);
    } else if (frame.type === "said") {
      line("eris", frame.text ?? "").setAttribute("data-kind", frame.kind ?? "other");
      read(frame.text ?? "");
    } else if (frame.type === "turn") {
      const text = frame.text ?? "";
      if (frame.kind === "started") working(frame.turn);
      else if (frame.kind === "delta") {
        const at = turns.get(frame.turn);
        if (at) at.textContent += text;
        else line("eris", text, frame.turn);
      } else if (frame.kind === "error" || frame.kind === "offline") {
        const at = turns.get(frame.turn) ?? line("eris", "", frame.turn);
        at.textContent = text;
        if (frame.kind === "error") at.setAttribute("data-failed", "");
        if (frame.kind === "error") working(null);
      } else if (frame.kind === "completed") {
        working(null);
        read(turns.get(frame.turn)?.textContent ?? "");
      }
    } else if (frame.type === "bye") {
      state(frame.why === "unpaired" ? "unpaired" : frame.why);
    }
    if (frame.type !== "bye" && shown !== "unpaired" && !running) label();
  };

  speakButton.addEventListener("click", () => {
    speak = !speak;
    storage?.setItem(SPEAK_KEPT, speak ? "on" : "off");
    if (!speak) speech?.cancel();
    label();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) return;
    // A tap lets the phone speak later in the turn (iOS needs one).
    if (speak && speech) speech.speak(new SpeechSynthesisUtterance(""));
    field.value = "";
    line("me", text);
    try {
      const said = await api.tell(text);
      if (said.failed) line("eris", said.failed).setAttribute("data-failed", "");
      else if (said.answered) {
        // It answered one of her questions: her reply, and no turn.
        if (said.reply) {
          line("eris", said.reply);
          read(said.reply);
        }
      } else working(said.turn);
    } catch (why) {
      if (why instanceof Unpaired) state("unpaired");
      else {
        field.value = text;
        status.textContent = wordOf(lang, "failed");
      }
    }
  });
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  stop.addEventListener("click", () => {
    if (running) void api.stop(running).catch(() => {});
  });

  state(api.paired() ? "connecting" : "unpaired");
  return { heard, state, waiting: () => lastWaiting, asks: () => lastAsks };
}

/** Pair when the page came from a QR code, then keep the stream open; each again after a loss. */
export async function connect(
  api,
  page,
  name,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  if (!api.paired()) return page.state("unpaired");
  const rest = (tries) => wait(RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]);
  for (let tries = 0; api.fresh(); tries++) {
    try {
      page.heard(await api.pair(name));
    } catch (why) {
      if (why instanceof Unpaired) return page.state("unpaired");
      page.state("lost");
      await rest(tries);
    }
  }
  for (let tries = 0; api.paired(); tries++) {
    let bye = null;
    try {
      await api.listen((frame) => {
        tries = 0;
        if (frame.type === "bye") bye = frame.why;
        page.heard(frame);
      });
    } catch (why) {
      if (why instanceof Unpaired) return page.state("unpaired");
    }
    // Another window has the page now; the desk switched it off: say so, and wait longer.
    if (bye === "replaced" || bye === "unpaired") return;
    if (bye !== "off") page.state("lost");
    await rest(tries);
  }
  return page.state("unpaired");
}

/** Start the page in the phone's browser. */
export function boot() {
  const root = document.querySelector("[data-phone]");
  if (!root) return;
  const api = createApi({
    fetch: (...args) => fetch(...args),
    storage: localStorage,
    location,
    history,
    now: () => Date.now(),
  });
  const page = mountPhone(root, {
    api,
    speech: typeof speechSynthesis === "undefined" ? null : speechSynthesis,
    storage: localStorage,
    lang: navigator.language,
  });
  void connect(api, page, deviceName(navigator.userAgent));
}
