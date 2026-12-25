// "Validate with…": pick a JSON Schema for the file on screen with the palette (the .json files
// beside it, or any path typed), keep the choice for that file in the store (schemas.js pickedKey),
// and check the file against it.
import { Problem, said } from "./said.js";
import { CHECKED, folderOf, join, nameOf, pickedKey } from "./schemas.js";
import { t } from "./words.js";

/**
 * @typedef {import("./data.js").File} File
 * @typedef {import("./data.js").View} View
 */

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/**
 * @param {Pick<import("@endue-ai/app-sdk").AppContext, "bridge" | "commands">} ctx
 * @param {{ current(): File | undefined, view: View,
 *   say(what: import("./said.js").Said | Error): void, check(file: File): Promise<void> }} hooks
 *   check: run the file's schema check and show it
 */
export function createValidateWith({ bridge, commands }, { current, view, say, check }) {
  return async () => {
    const file = current();
    if (!file) return say({ id: "validate.none" });
    if (!CHECKED.has(file.opened.format) || !file.opened.doc)
      return say({ id: "validate.format", params: { format: file.opened.label } });
    const { name } = file;
    const folder = folderOf(file.path);
    const listed = await bridge
      .call("fs.list", { path: folder, scope: { permission: "fs:read", paths: [`${folder}/**`] } })
      .catch(() => ({ entries: [] }));
    const items = listed.entries
      .filter((e) => e.kind === "file" && /\.json$/i.test(e.name) && e.name !== file.name)
      .map((e) => ({ id: `${folder}/${e.name}`, label: e.name, detail: folder }));
    let picked;
    try {
      picked = await commands.run("desk.palette.pick", {
        title: t("validate.title", { name }),
        items,
        free: true,
        placeholder: "~/path/to/schema.json",
      });
    } catch (error) {
      if (codeOf(error) !== "cancelled") say({ id: "validate.palette" });
      return;
    }
    if (typeof picked !== "string" || picked.trim() === "") return;
    const schema = join(folder, picked.trim());
    if (/[*?]/u.test(schema)) return say({ id: "validate.exact" });
    const scope = { permission: /** @type {const} */ ("fs:read"), paths: [schema] };
    try {
      await bridge.call("fs.stat", { path: schema, scope });
    } catch (error) {
      if (codeOf(error) === "permission_denied") {
        const permission = await bridge
          .call("perm.request", {
            permission: scope,
            reason: t("validate.reason", { name, schema }),
          })
          .catch(() => ({ granted: false }));
        if (!permission.granted)
          return say(
            new Problem(said("read.failed", "Could not read {path}.", { path: schema }), error),
          );
      }
    }
    const value = { file: file.path, schema };
    await bridge.call("store.set", { key: pickedKey(file.path), value }).catch(() => {});
    view.schema(file.buffer, { state: "loading", how: "picked", source: schema, errors: [] });
    await check(file);
    say({
      id: file.schema.state === "valid" ? "validate.matches" : "validate.checked",
      params: { name, schema: nameOf(schema) },
    });
  };
}
