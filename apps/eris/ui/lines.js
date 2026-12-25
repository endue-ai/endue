// A conversation's lines as the core keeps them (ADR 0506), as the person reads them: what they
// said, what Eris answered, each step she took and what she said when a turn failed. Text is
// always text, never markup.
import { t } from "./say.js";

/** @typedef {import("@endue-ai/bridge").BrainConversationLine} Line */

/** Who said a line of `kind`, in the desk's language. */
export const whoSaid = (/** @type {string} */ kind) =>
  t(
    kind === "person"
      ? "conversation.you"
      : kind === "error"
        ? "conversations.couldNot"
        : "conversation.eris",
  );

/** One line as an article: its speaker and its text, or a step as one muted sentence. */
export function lineArticle(/** @type {Document} */ doc, /** @type {Line} */ line) {
  const article = doc.createElement("article");
  article.dataset.kind = line.kind;
  if (line.kind === "step") {
    const what = line.title || line.command || "";
    const step = doc.createElement("small");
    step.textContent = t(
      line.ok === false ? "conversations.stepFailed" : "conversations.stepDone",
      {
        step: what,
      },
    );
    article.append(step);
    return article;
  }
  const who = doc.createElement("strong");
  who.textContent = whoSaid(line.kind);
  const text = doc.createElement("p");
  text.textContent = line.text ?? "";
  article.append(who, text);
  if (line.attachments?.length) {
    const named = doc.createElement("small");
    named.textContent = t("conversations.attached", { names: line.attachments.join(", ") });
    article.append(named);
  }
  return article;
}

/** The Now tab's messages of `lines`: the person's and Eris's, a failure as hers; steps left out. */
export function messagesOf(/** @type {Line[]} */ lines) {
  return lines
    .filter((line) => line.kind !== "step" && line.text)
    .map((line) => ({
      role: line.kind === "person" ? "user" : "assistant",
      text: /** @type {string} */ (line.text),
    }));
}
