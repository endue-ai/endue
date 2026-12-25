// Under a post's detail: Reply, where the account's network takes replies, and Delete, on the
// account's own post where the network lets it, asking once and naming the post. Built once and
// shown or hidden, so a reply being written keeps its caret while the list changes around it.
import { caught, confirmDialog, showStatus } from "@endue-ai/ui";
import { firstLines } from "./model.js";
import { el } from "./rows.js";
import { lost } from "./writer.js";

/**
 * @typedef {import("./model.js").Post} Post
 * @typedef {{
 *   t(id: string, params?: Record<string, unknown>): string,
 *   postActions(post: Post): { reply: boolean, delete: boolean },
 *   reply(post: Post, text: string): Promise<unknown>,
 *   deletePost(post: Post): Promise<unknown>,
 * }} Deps
 */

/** @param {Document} doc @param {Deps} deps */
export function mountTalk(doc, deps) {
  const t = deps.t;
  const button = (/** @type {string} */ cls, /** @type {() => void} */ click) => {
    const b = /** @type {HTMLButtonElement} */ (el(doc, "button", `desk-btn ${cls}`));
    b.type = "button";
    b.onclick = click;
    return b;
  };
  const box = el(doc, "div", "talk");
  const bar = el(doc, "div", "talk-bar");
  const reply = button("desk-btn-secondary talk-reply", () => go("replying"));
  const remove = button("desk-btn-quiet talk-delete", () => void deleteIt());
  bar.append(reply, remove);
  const form = el(doc, "div", "talk-form");
  const text = /** @type {HTMLTextAreaElement} */ (el(doc, "textarea", "desk-field talk-text"));
  text.rows = 3;
  text.oninput = () => draw(post);
  const send = button("desk-btn-primary talk-send", () => void sendReply());
  const cancel = button("desk-btn-quiet talk-cancel", () => go("idle"));
  form.append(text, send, cancel);
  const note = el(doc, "div", "desk-status-line talk-note");
  note.setAttribute("role", "status");
  box.append(bar, form, note);

  /** @type {Post | undefined} */
  let post;
  /** @type {"idle" | "replying" | "sending"} */
  let mode = "idle";
  /** Takes the question back when another post is open. @type {AbortController | undefined} */
  let asking;
  /** @type {import("@endue-ai/ui").Status} */
  let said = null;

  const go = (/** @type {typeof mode} */ next) => {
    mode = next;
    if (next !== "sending") said = null;
    draw(post);
    (next === "replying" ? text : reply).focus();
  };
  /** What did not go through, unless the network may have done it and only its answer was lost. */
  const failed = (
    /** @type {unknown} */ e,
    /** @type {string} */ title,
    /** @type {Post} */ p,
  ) => ({
    ...(lost(e)
      ? {
          text: t("talk.unknown", { network: p.network.name }),
          tone: /** @type {const} */ ("warning"),
        }
      : caught(e, title)),
    dismiss: () => {
      said = null;
      draw(post);
    },
  });
  async function sendReply() {
    const p = post;
    const words = text.value.trim();
    if (!p || !words) return;
    mode = "sending";
    draw(p);
    try {
      await deps.reply(p, words);
      text.value = "";
      said = t("talk.replied", { network: p.network.name });
      mode = "idle";
    } catch (e) {
      said = failed(e, t("talk.replyFailed"), p);
      mode = "replying";
    }
    draw(post);
  }
  async function deleteIt() {
    const p = post;
    if (!p) return;
    asking = new AbortController();
    const sure = await confirmDialog({
      title: t("talk.confirm", {
        post: firstLines(p.text || p.title, 80) || t("post", { author: p.author || p.accountName }),
      }),
      body: t("talk.confirmText", { network: p.network.name }),
      action: t("talk.delete"),
      danger: true,
      signal: asking.signal,
    });
    if (!sure) return;
    mode = "sending";
    draw(p);
    try {
      await deps.deletePost(p);
      said = t("talk.deleted", { network: p.network.name });
    } catch (e) {
      said = failed(e, t("talk.deleteFailed"), p);
    }
    mode = "idle";
    draw(post);
  }

  /** Show what the post allows; another post starts over. */
  function draw(/** @type {Post | undefined} */ next) {
    if (next?.key !== post?.key) {
      asking?.abort();
      mode = "idle";
      said = null;
      text.value = "";
    }
    post = next;
    const may = post ? deps.postActions(post) : { reply: false, delete: false };
    box.hidden = !post || (!may.reply && !may.delete && !said);
    reply.textContent = t("talk.reply");
    remove.textContent = t("talk.delete");
    reply.hidden = !may.reply;
    remove.hidden = !may.delete;
    bar.hidden = mode !== "idle";
    form.hidden = !(mode === "replying" || (mode === "sending" && text.value.trim() !== ""));
    text.placeholder = text.ariaLabel = t("talk.placeholder");
    send.textContent = t("talk.send");
    cancel.textContent = t("cancel");
    send.disabled = mode === "sending" || !text.value.trim();
    showStatus(note, said);
  }
  return { box, draw };
}
