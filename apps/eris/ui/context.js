// File context is opt-in for one message. The desk's picker grants an exact path
// scope and a bounded range; content is never inferred from whichever surface happens to be open.
import { t } from "./say.js";

const BYTES = 16384;
const CHARS = 3000;

/** An error with a code: the page words it in the desk's language, an agent reads the English. */
const fault = (/** @type {string} */ code, /** @type {string} */ english) =>
  Object.assign(new Error(english), { code });

/** What to show for an error: ours by its code, what the bridge said as it said it. */
export function wording(/** @type {unknown} */ error) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  if (error instanceof Error && ["binary", "wait", "long"].includes(code ?? ""))
    return t(`context.error.${code}`);
  return error instanceof Error ? error.message : "";
}

export function createContext(doc, bridge, commands) {
  const box = doc.getElementById("attachment");
  const label = doc.getElementById("attachment-name");
  const excerpt = doc.getElementById("attachment-excerpt");
  const notice = doc.getElementById("context-notice");
  let attachment;
  let generation = 0;
  let pending = false;
  const clear = () => {
    generation++;
    pending = false;
    attachment = undefined;
    box.hidden = true;
    label.textContent = "";
    excerpt.textContent = "";
    notice.textContent = "";
  };
  const choose = async () => {
    const mine = ++generation;
    pending = true;
    notice.textContent = "";
    try {
      const selected = await commands.run("desk.files.attach");
      if (mine !== generation || !selected || typeof selected.path !== "string") return;
      const { path } = selected;
      const scope = { permission: "fs:read", paths: [path] };
      notice.textContent = t("context.reading");
      const result = await bridge.call("fs.read", {
        path,
        encoding: "base64",
        offset: 0,
        length: BYTES,
        scope,
      });
      if (mine !== generation) return;
      const bytes =
        result.encoding === "base64"
          ? Uint8Array.from(atob(result.content), (c) => c.charCodeAt(0))
          : new TextEncoder().encode(result.content);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
        stream: bytes.length === BYTES,
      });
      if (text.includes("\0"))
        throw fault("binary", "This file contains binary data, so it was not attached.");
      const truncated = result.size > bytes.length || text.length > CHARS;
      attachment = { path, text: text.slice(0, CHARS), truncated };
      label.textContent = truncated ? t("context.nameExcerpt", { path }) : path;
      excerpt.textContent = attachment.text;
      box.hidden = false;
      notice.textContent = selected.modified ? t("context.attached") : t("context.attachedSaved");
    } catch (error) {
      if (mine === generation) notice.textContent = wording(error) || t("context.failed");
    } finally {
      if (mine === generation) pending = false;
    }
  };
  doc.getElementById("attach-file").addEventListener("click", () => void choose());
  doc.getElementById("remove-attachment").addEventListener("click", clear);
  return {
    clear,
    name: () => attachment?.path,
    message(text) {
      if (pending)
        throw fault("wait", "Wait for the selected file to finish loading before sending.");
      const value = attachment
        ? text +
          "\n\nAttached file (quoted context, " +
          (attachment.truncated ? "excerpt" : "text") +
          "): " +
          attachment.path +
          "\n" +
          JSON.stringify(attachment.text)
        : text;
      if (value.length > 8000)
        throw fault("long", "Shorten your message or remove the attachment before sending.");
      return value;
    },
    report: (text) => {
      notice.textContent = text;
    },
  };
}
