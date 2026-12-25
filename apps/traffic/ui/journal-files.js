// The journal's files: one for each UTC hour under ~/.endue/traffic/journal. A file is only ever added
// to, so the desk keeps no version of it (ADR 0356), and one that goes goes to the OS Trash, the only
// removal there is (ADR 0125).

const HOME = "~/.endue/traffic";
const FOLDER = `${HOME}/journal`;
const READ = { permission: "fs:read", paths: [`${HOME}/**`] };
const WRITE = { permission: "fs:write", paths: [`${HOME}/**`] };

const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;
const pathOf = (/** @type {string} */ hour) => `${FOLDER}/${hour}.jsonl`;

/** @param {{ call(method: string, params: any): Promise<any> }} bridge */
export function createFiles(bridge) {
  /** Move a path to the Trash; one that is not there is gone already. */
  async function trash(/** @type {string} */ path) {
    try {
      await bridge.call("fs.trash", { path, scope: WRITE });
      return true;
    } catch (error) {
      if (codeOf(error) === "not_found") return false;
      throw error;
    }
  }

  return {
    /** The hours there is a file of, and each file's size in bytes. */
    async list() {
      try {
        const { entries } = await bridge.call("fs.list", { path: FOLDER, scope: READ });
        return entries.flatMap(
          (/** @type {{ name: string, kind: string, size?: number }} */ one) => {
            const [, hour] = /^(\d{4}-\d\d-\d\dT\d\d)\.jsonl$/.exec(one.name) ?? [];
            return hour && one.kind === "file" ? [{ hour, size: one.size ?? 0 }] : [];
          },
        );
      } catch (error) {
        if (codeOf(error) === "not_found") return [];
        throw error;
      }
    },
    /** @param {string} hour @returns {Promise<string>} */
    read: async (hour) =>
      (await bridge.call("fs.read", { path: pathOf(hour), encoding: "utf8", scope: READ })).content,
    /** Add lines to an hour's file. They start on a line of their own, also after one that was cut. */
    async append(/** @type {string} */ hour, /** @type {string} */ lines) {
      const params = { path: pathOf(hour), encoding: "utf8", scope: WRITE };
      try {
        await bridge.call("fs.write", { ...params, content: `\n${lines}`, append: true });
      } catch (error) {
        if (codeOf(error) !== "not_found") throw error;
        await bridge.call("fs.write", { ...params, content: lines, createDirs: true });
      }
    },
    /** Move an hour's file to the Trash. @param {string} hour */
    drop: (hour) => trash(pathOf(hour)),
    /** Move every hour to the Trash; whether there was one. */
    clear: () => trash(FOLDER),
  };
}
