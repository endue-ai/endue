// What the explorer asks of the desk through the command registry (cmd.invoke under its cmd:invoke
// grant): opening a file in the app the desk's rules name, one answer typed or one question asked
// in the palette, and the file the person works in.
import { nameOf } from "./tree.js";
import { Failure, note } from "./words.js";

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";
const asString = (/** @type {unknown} */ value) =>
  typeof value === "string" && value !== "" ? value : undefined;

/** @param {import("@endue-ai/app-sdk").AppContext["commands"]} commands */
export function createDeskLink(commands) {
  return {
    /**
     * Open a file where the desk says. The desk reports a file nobody opens; so does this, with the
     * code `no_opener`.
     */
    open: async (/** @type {string} */ path) => {
      try {
        await commands.run("desk.files.open", { path });
      } catch (error) {
        const off = codeOf(error) === "unknown_command";
        const name = nameOf(path);
        const why = off ? note("error.openOff", {}, "The desk's file commands are off.") : error;
        const failed = new Failure("error.open", { name }, `Could not open ${name}.`, why);
        // A file that no rule names is `failed` to the desk: "desk.files.open: failed: no app opens <path>".
        const text = error instanceof Error ? error.message : String(error);
        const unknown = /^(?:[a-z.-]+: [a-z_]+: )?no app opens /.test(text);
        throw Object.assign(failed, { code: unknown ? "no_opener" : codeOf(error) });
      }
    },

    /**
     * The person types one answer in the palette, from `query` when given; undefined when nothing
     * was picked.
     */
    pick: async (
      /** @type {string} */ title,
      /** @type {string} */ placeholder,
      /** @type {string | undefined} */ query = undefined,
    ) => {
      const args = { title, items: [], free: true, placeholder, ...(query ? { query } : {}) };
      try {
        return asString(await commands.run("desk.palette.pick", args));
      } catch (error) {
        if (codeOf(error) !== "unknown_command") return undefined;
        throw new Failure("error.noPalette", { title }, `${title}: the palette is not available.`);
      }
    },

    /**
     * One question in the palette: whether the answer `yes` was picked (Escape is no). The first item
     * is the one Enter picks, so a question that cannot be undone puts the answer that keeps first.
     */
    confirm: async (
      /** @type {string} */ title,
      /** @type {Array<{ id: string, label: string, detail: string }>} */ items,
      /** @type {string} */ yes,
    ) => {
      try {
        return (await commands.run("desk.palette.pick", { title, items })) === yes;
      } catch (error) {
        if (codeOf(error) !== "unknown_command") return false;
        const asked = title.replace(/[?？]$/, "");
        throw new Failure(
          "error.noAsk",
          { title: asked },
          `${asked}: the palette is not available to ask.`,
        );
      }
    },

    /** The file the person works in: the most recent buffer that holds one. */
    inUse: async () => {
      const buffers = await commands.run("desk.buffers.list").catch(() => []);
      const current = Array.isArray(buffers)
        ? buffers.find((b) => typeof (/** @type {{ path?: unknown }} */ (b)?.path) === "string")
        : undefined;
      return asString(/** @type {{ path?: unknown }} */ (current)?.path);
    },
  };
}
