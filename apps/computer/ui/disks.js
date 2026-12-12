// The tools for what a person does from the Dock and the Finder's sidebar (ADR 0662): hide an app,
// list the disks that can be ejected, eject one, and empty the Trash. Hide and eject ask for no
// card: showing the app or connecting the disk again undoes them. Emptying the Trash cannot be
// undone: its command is irreversible, so the core held it for the person at cmd.invoke (and
// while they are away, until they are back), and the call names that invocation, good once.

/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */
/** @typedef {(method: string, params?: Record<string, unknown>) => Promise<any>} See */
/** @typedef {(wanted: unknown) => Promise<any>} AppOf */

/** The disk named by its name or its path, among those that can be ejected. */
const diskOf = (/** @type {any[]} */ volumes, /** @type {unknown} */ wanted) => {
  const text = String(wanted ?? "").trim();
  if (!text) throw new Error("Say which disk: its name or its path, from endue.computer.volumes.");
  const lower = text.toLowerCase();
  const found = volumes.find((v) => v.path === text || v.name.toLowerCase() === lower);
  if (!found)
    throw new Error(`No disk ${text} can be ejected now: endue.computer.volumes lists them.`);
  return found;
};

/**
 * @param {Act} act
 * @param {See} see
 * @param {AppOf} app
 * @param {(result: any) => unknown} done
 */
export function diskTools(act, see, app, done) {
  return {
    async hide(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running.`);
      return done(await act("computer.apps.hide", { pid: found.pid }, invocation));
    },
    async volumes() {
      const { volumes } = await see("computer.volumes.list");
      return { volumes: volumes.map((/** @type {any} */ v) => ({ name: v.name, path: v.path })) };
    },
    async eject(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const { volumes } = await see("computer.volumes.list");
      const disk = diskOf(volumes, args.disk);
      const { ejected } = await act("computer.volumes.eject", { path: disk.path }, invocation);
      return { ejected: { name: ejected.name, path: ejected.path } };
    },
    async "empty-trash"(/** @type {Record<string, any>} */ _args, /** @type {any} */ invocation) {
      const { items } = await act("computer.trash.empty", {}, invocation);
      return { emptied: true, items };
    },
  };
}
