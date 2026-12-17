// What the person hands Eris with the next line (ED-35): files picked with Attach go by their paths
// to brain.say's attachments, the core path the shell's drop, paste and picker take (ED-12, ADR
// 0485). The core reads them for that turn: a picture as a picture, a text file as an excerpt with
// its path, anything else as its name, type and size. Each shows as a chip in the line until Send,
// and its close icon takes it back; a send that fails gives them back.
import { t } from "./say.js";

/** A line takes at most this many, as brain.say does. */
export const MOST = 10;

/** What to show for an error: ours by its code, what the bridge said as it said it. */
function wording(/** @type {unknown} */ error) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  if (error instanceof Error && code === "many") return t("context.error.many");
  return error instanceof Error ? error.message : "";
}

/** The last part of a path. */
const nameOf = (/** @type {string} */ path) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function createContext(doc, bridge, commands) {
  const list = doc.getElementById("attachments");
  const notice = doc.getElementById("context-notice");
  /** @type {string[]} */
  let paths = [];
  const draw = () => {
    list.hidden = paths.length === 0;
    list.replaceChildren(
      ...paths.map((path) => {
        const name = nameOf(path);
        const chip = doc.createElement("li");
        chip.className = "desk-chip attach-chip";
        chip.dataset.path = path;
        chip.title = path;
        const label = doc.createElement("span");
        label.className = "attach-name";
        label.textContent = name;
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.className = "desk-icon-btn attach-remove";
        remove.setAttribute("aria-label", t("attach.removeName", { name }));
        remove.title = t("attach.removeName", { name });
        const cross = doc.createElement("desk-icon");
        cross.setAttribute("name", "close");
        cross.setAttribute("size", "12");
        remove.append(cross);
        remove.addEventListener("click", () => {
          paths = paths.filter((p) => p !== path);
          notice.textContent = "";
          draw();
          doc.getElementById("say-text")?.focus();
        });
        chip.append(label, remove);
        return chip;
      }),
    );
  };
  /** Add `chosen` after what waits, once each, up to `MOST` in all. */
  const add = (/** @type {string[]} */ chosen) => {
    const fresh = chosen.filter((path, i) => !paths.includes(path) && chosen.indexOf(path) === i);
    const room = Math.max(0, MOST - paths.length);
    paths = [...paths, ...fresh.slice(0, room)];
    notice.textContent = fresh.length > room ? t("context.error.many") : "";
    draw();
  };
  /**
   * The host's own dialog names any file; a desk without a window to show one in offers its open
   * text files instead (desk.files.attach). Either way the person's pick is the consent.
   */
  const pick = async () => {
    try {
      const chosen = await bridge.call("dialog.open", {
        multiple: true,
        title: t("attach.button"),
      });
      return chosen?.cancelled ? [] : (chosen?.paths ?? []);
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code !== "unsupported") throw error;
      const selected = await commands.run("desk.files.attach");
      return typeof selected?.path === "string" ? [selected.path] : [];
    }
  };
  const choose = async () => {
    notice.textContent = "";
    try {
      const chosen = await pick();
      if (chosen.length) add(chosen);
    } catch (error) {
      notice.textContent = wording(error) || t("context.failed");
    }
  };
  doc.getElementById("attach-file").addEventListener("click", () => void choose());
  draw();
  return {
    /** The names of what waits, for the history's line. */
    names: () => paths.map(nameOf),
    /** All that waits, as brain.say takes it; none waits any more. */
    take() {
      const taken = paths;
      paths = [];
      notice.textContent = "";
      draw();
      return taken.map((path) => ({ path }));
    },
    /** A send that failed gives `taken` back, ahead of any added since. */
    restore(/** @type {{ path: string }[]} */ taken) {
      const back = taken.map((a) => a.path);
      paths = [...back, ...paths.filter((p) => !back.includes(p))].slice(0, MOST);
      draw();
    },
  };
}
