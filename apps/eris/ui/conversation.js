// A readable, bounded log of the conversation Eris goes on in. The core keeps it (ADR 0506): the
// page shows what the core holds (show) and streams a turn of its own into it, and keeps nothing
// of it in the frame's state (ADR 0575). Only the current answer's text node changes while it streams.
import { t } from "./say.js";

const LIMIT = 50;
const TEXT_LIMIT = 20000;

/** @typedef {{ role: "user" | "assistant", text: string }} Message */

export function createConversation(doc, state) {
  const root = doc.getElementById("conversation");
  // Before #1156 the page kept its messages in the frame's state; the core keeps them now.
  const saved = state?.get();
  if (saved && typeof saved === "object" && "conversation" in saved) {
    const { conversation: _old, ...rest } = saved;
    state.set(rest);
  }
  /** @type {Message[]} */
  const messages = [];
  let current;
  let paragraph;
  let status;
  const follows = () => root.scrollHeight - root.scrollTop - root.clientHeight < 40;
  const down = (follow) => {
    if (follow) root.scrollTop = root.scrollHeight;
  };
  const row = (message) => {
    const article = doc.createElement("article");
    article.dataset.role = message.role;
    const who = doc.createElement("strong");
    who.textContent = t(message.role === "user" ? "conversation.you" : "conversation.eris");
    const text = doc.createElement("p");
    text.textContent = message.text;
    article.append(who, text);
    root.append(article);
    return { article, text };
  };
  const add = (message) => {
    messages.push(message);
    while (messages.length > LIMIT) {
      messages.shift();
      root.firstElementChild?.remove();
    }
    return row(message);
  };
  const clip = (text) => (text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text);
  return {
    /** Show `shown`, the last of them, in place of what is there: the conversation the core keeps. */
    show(/** @type {Message[]} */ shown) {
      messages.length = 0;
      root.replaceChildren();
      current = undefined;
      for (const message of shown.slice(-LIMIT)) add({ ...message, text: clip(message.text) });
      down(true);
    },
    /** The desk's language changed: who spoke is worded again. */
    words() {
      for (const who of root.querySelectorAll("article > strong"))
        who.textContent = t(
          who.parentElement?.dataset.role === "user" ? "conversation.you" : "conversation.eris",
        );
    },
    /** The person's line, with the names of the files that go with it, and her answer to come. */
    begin(text, /** @type {string[]} */ names = []) {
      const follow = follows();
      add({
        role: "user",
        text: names.length ? t("conversation.attached", { text, path: names.join(", ") }) : text,
      });
      current = { role: "assistant", text: "" };
      const made = add(current);
      paragraph = made.text;
      status = doc.createElement("small");
      status.textContent = t("conversation.waiting");
      made.article.append(status);
      down(follow);
    },
    answer(text, final = false) {
      if (!current) return;
      const follow = follows();
      current.text =
        text.length > TEXT_LIMIT
          ? `${text.slice(0, TEXT_LIMIT)}\n${t("conversation.excerpt")}`
          : text;
      paragraph.textContent = current.text;
      status.textContent = final ? "" : t("conversation.answering");
      down(follow);
    },
    notice(text, failed = false) {
      if (!current) return;
      status.textContent = text;
      if (failed) {
        current.text += (current.text ? "\n" : "") + text;
        paragraph.textContent = current.text;
        status.textContent = "";
      }
    },
  };
}
