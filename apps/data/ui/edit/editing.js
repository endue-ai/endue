// Editing and saving the data app's open files (ADR 0071), without a DOM. Edits of one file run
// in order, in its session (the page's, or the worker's above 1 MiB); the first since a load or a
// save marks its buffer unsaved with desk.buffers.update. desk.files.save writes the file's bytes
// with fs.write in the selected file's scope. A text-tier file first chooses a writable destination
// in the save dialog (save-copy.js). Each file
// also keeps the values its edits set since the file on disk, for a sleep to keep (keep.js).

import { Problem, said } from "../said.js";
import { t } from "../words.js";
import { createSaveChoice } from "./save-copy.js";
import { MAX_EDIT, readOnly } from "./session.js";
import { bytesSum } from "./sum.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("../formats.js").Opened} Opened
 * @typedef {import("./session.js").EditTier} EditTier
 * @typedef {object} EditedFile The part of an open file editing reads and writes
 * @property {string} buffer
 * @property {string} path
 * @property {string} name
 * @property {Opened} opened
 * @property {EditTier} tier
 * @property {import("./session.js").Why} [why]
 * @property {ReturnType<typeof import("./session.js").createSession>} [session] Below 1 MiB
 * @property {boolean} [edited] Marked unsaved since the last load or save
 * @property {Promise<unknown>} [pending] The edits still running
 * @property {Map<string, import("../keep.js").Value>} [values] What the edits set since the file
 *   on disk, by path: replaced, never changed in place, so a save can tell what came after it
 * @property {import("../keep.js").Base} [base] The bytes on disk the values are set on
 * @typedef {{ shown(): EditedFile | undefined, held(buffer: string): EditedFile,
 *   changed(file: EditedFile): Promise<void>, say(what: import("../said.js").Said): void }} Hooks
 */

const nameOf = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);
const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** Base64 of the bytes, in pieces small enough for String.fromCharCode. */
function base64(/** @type {Uint8Array} */ bytes) {
  const native = /** @type {{ toBase64?: () => string }} */ (/** @type {unknown} */ (bytes));
  if (typeof native.toBase64 === "function") return native.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * @param {Pick<AppContext, "bridge" | "commands">} ctx
 * @param {Hooks} hooks
 */
export function createEditing({ bridge, commands }, hooks) {
  const choice = createSaveChoice(bridge);

  const current = () => {
    const file = hooks.shown();
    if (!file) throw new Problem(said("edit.none", "Open a file first."));
    return file;
  };

  /** Write `bytes` to `path`; when the grants do not cover it, ask for that file. */
  const write = async (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => {
    if (/[*?]/u.test(path))
      throw new Problem(said("save.exact", "Choose an exact file path to save."));
    const scope = { permission: /** @type {const} */ ("fs:write"), paths: [path] };
    const content = base64(bytes);
    const call = () => bridge.call("fs.write", { path, content, encoding: "base64", scope });
    const refusal = new Problem(said("save.refused", "Not allowed to write {path}.", { path }));
    const failed = (/** @type {unknown} */ error) =>
      codeOf(error) === "permission_denied"
        ? refusal
        : new Problem(
            said("save.failed", "Could not write {path}: {code}.", { path, code: codeOf(error) }),
          );
    try {
      return await call();
    } catch (error) {
      if (codeOf(error) !== "permission_denied") throw failed(error);
    }
    // perm.request answers a refusal as a result; a failed ask counts as one.
    const decision = await bridge
      .call("perm.request", { permission: scope, reason: t("save.reason", { path }) })
      .catch(() => ({ granted: false }));
    if (!decision.granted) throw refusal;
    try {
      return await call();
    } catch (error) {
      throw failed(error);
    }
  };

  /** Set `values` of `file`; false when it already reads so. */
  const apply = async (
    /** @type {EditedFile} */ file,
    /** @type {import("../keep.js").Value[]} */ values,
  ) => {
    const remote = file.opened.remote;
    if (remote) {
      const { changed, ...meta } = await remote.request("edit", { values });
      if (changed) file.opened = { ...meta, remote };
      return changed;
    }
    const session = /** @type {NonNullable<EditedFile["session"]>} */ (file.session);
    const { changed } = session.editAll(values);
    if (changed) file.opened = session.opened;
    return changed;
  };

  /** Change one field after the file's earlier edits, leaving its bytes unsaved. */
  const editFile = (
    /** @type {EditedFile} */ file,
    /** @type {number[]} */ path,
    /** @type {string} */ text,
  ) => {
    const done = (file.pending ?? Promise.resolve()).then(async () => {
      if (file.tier === "read-only") throw readOnly(file);
      if (!(await apply(file, [[path, text]]))) return false;
      file.values = new Map(file.values).set(path.join("/"), [path, text]);
      if (!file.edited) {
        file.edited = true;
        commands.run("desk.buffers.update", { id: file.buffer, modified: true }).catch(() => {});
      }
      await hooks.changed(file);
      return true;
    });
    file.pending = done.catch(() => {});
    return done;
  };

  return {
    editFile,
    /**
     * Put back on `file`, opened again from disk, the values a sleep kept: false when one of them
     * cannot be set (the file changed meanwhile, or opens in another tier).
     * @param {EditedFile} file
     * @param {import("../keep.js").Value[]} values
     */
    async restore(file, values) {
      if (file.tier === "read-only") return false;
      try {
        await apply(file, values);
      } catch {
        return false;
      }
      file.values = new Map(values.map(([path, text]) => [path.join("/"), [path, text]]));
      return true;
    },

    /**
     * The editor's text for the value at `path` (root index, then child indexes) of the file shown.
     * @param {number[]} path
     * @returns {Promise<string>}
     */
    async begin(path) {
      const file = current();
      if (file.tier === "read-only") throw readOnly(file);
      const remote = file.opened.remote;
      const { text } = remote
        ? await remote.request("begin", { path })
        : /** @type {NonNullable<EditedFile["session"]>} */ (file.session).valueOf(path);
      return text;
    },

    /**
     * Set the value at `path` of the file shown from the editor's text, after its earlier edits.
     * @param {number[]} path
     * @param {string} text
     */
    edit(path, text) {
      return editFile(current(), path, text);
    },

    /**
     * Answer desk.files.save: the file's bytes to its path, or for a text-tier file to its copy when
     * the person chooses so. Throws, in words, when nothing was saved.
     * @param {string} buffer
     * @param {string} [asked] The path the desk names
     */
    async save(buffer, asked) {
      const file = hooks.held(buffer);
      const { name } = file;
      await file.pending;
      if (file.tier === "read-only") throw readOnly(file);
      let target = asked ?? file.path;
      if (file.tier === "text") {
        const answer = await choice.ask({ path: file.path, format: file.opened.label });
        if (!answer) throw new Problem(said("save.not", "Did not save {name}.", { name }));
        target = answer;
      }
      const remote = file.opened.remote;
      /** @type {Uint8Array} */
      const bytes = remote
        ? await remote.request("bytes")
        : /** @type {NonNullable<EditedFile["session"]>} */ (file.session).bytes;
      if (bytes.length > MAX_EDIT)
        throw new Problem(
          said("save.large", "Did not save {name}: Data saves files up to 64 MiB.", { name }),
        );
      const before = file.values;
      await write(target, bytes);
      if (file.tier === "text") choice.saved(file.path, target);
      file.edited = false;
      // The file on disk is what was written: only values set after it are unsaved. A copy leaves
      // the file as it was.
      if (target === file.path) {
        file.base = { size: bytes.length, sum: bytesSum(bytes) };
        const after = [...(file.values ?? [])].filter(([key, value]) => before?.get(key) !== value);
        file.values = after.length > 0 ? new Map(after) : undefined;
      }
      hooks.say(
        target === file.path
          ? { id: "save.done", params: { name } }
          : { id: "save.copied", params: { copy: nameOf(target), name } },
      );
    },

    /** The file closed: its save question is asked again when it opens again. */
    closed(/** @type {string} */ path) {
      choice.forget(path);
    },
  };
}
