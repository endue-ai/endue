// A container's file dropped on a folder of a desk without Docker (#1760): before it asks about names
// already there, the drop asks the desk (cmd.list) whether it has endue.docker.copy-out. Without it
// the drop says, in the explorer's words, that Docker is not available: nothing is asked, trashed or
// copied. A copy that finds the command gone after it was listed says the same.
import { describe, expect, it } from "vitest";
import { stubFileTree } from "../../../packages/runtime/src/bridge/fs";
import { createDrops } from "../ui/drops.js";
import { DOCS, type Handlers, type MountOptions, mount } from "./harness";

const WORK = `${DOCS}/Work`;
const COPY_OUT = "endue.docker.copy-out";
const NO_DOCKER = "Docker is not available, so nothing was copied to Work.";
const CONTAINER = "3f771f073bb54447231a5e72d999ce7af2cfce86c3a48c1071ad600aa70beaa5";
const file = (path: string) => ({
  container: CONTAINER,
  path,
  name: path.slice(path.lastIndexOf("/") + 1),
  kind: "file" as const,
});
const dragged = (...files: Array<ReturnType<typeof file>>) =>
  files.map((value) => ({ type: "desk/json" as const, kind: "docker/file", value }));

/** The explorer over a Work folder that holds `hosts`; Docker's command only as `options` say. */
async function explorer(options: Pick<MountOptions, "commands" | "listed"> = {}) {
  const files = stubFileTree({
    files: { [`${WORK}/hosts`]: "127.0.0.1 localhost\n", [`${DOCS}/b.txt`]: "b" },
  });
  const mounted = await mount({
    handlers: files.handlers as Handlers,
    store: { tree: { expanded: [DOCS, WORK], selected: null } },
    pick: () => "replace",
    ...options,
  });
  const drop = async (items: ReturnType<typeof dragged>) => {
    const done = await mounted.host.dnd.drop({
      items,
      over: mounted.view.row(WORK),
      from: "endue.docker",
      effectAllowed: ["copy"],
    });
    await mounted.settle();
    return done;
  };
  return { ...mounted, drop };
}

describe("a container's file dropped on a desk without Docker", () => {
  it("a container file dropped without Docker says Docker is not available and copies nothing", async () => {
    const { drop, ran, params, view } = await explorer();
    const before = view.shown();
    expect(before.some((row) => row.endsWith(":file:hosts"))).toBe(true);
    expect(await drop(dragged(file("/etc/hosts"), file("/etc/os-release")))).toBe("none");
    expect(params("cmd.list")).toContainEqual({
      scope: { permission: "cmd:invoke", ids: [COPY_OUT] },
    });
    const said = view.statuses.at(-1) ?? "";
    expect(said).toBe(NO_DOCKER);
    expect(said).not.toContain(COPY_OUT);
    expect(said).not.toContain("no command");
    expect(ran("desk.palette.pick")).toEqual([]);
    expect(params("fs.trash")).toEqual([]);
    expect(params("perm.request")).toEqual([]);
    expect(ran(COPY_OUT)).toEqual([]);
    expect(view.shown()).toEqual(before);
  });

  it("a copy that finds the command gone says the same", async () => {
    // Listed, but nobody provides it any more: the core answers the run not_found.
    const { drop, ran, params, view } = await explorer({ listed: [COPY_OUT] });
    expect(await drop(dragged(file("/etc/os-release"), file("/etc/passwd")))).toBe("none");
    expect(ran(COPY_OUT)).toEqual([{ container: CONTAINER, path: "/etc/os-release", dest: WORK }]);
    expect(view.statuses.at(-1)).toBe(NO_DOCKER);
    expect(params("perm.request")).toEqual([]);
  });

  it("a refused copy still asks once, as before", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    let runs = 0;
    const said: unknown[] = [];
    const drops = createDrops(
      {
        bridge: {
          call: async (method: string, params: unknown) => {
            calls.push({ method, params });
            if (method === "cmd.list")
              return { commands: [{ id: COPY_OUT, title: "Copy out", provider: "endue.docker" }] };
            return { granted: true };
          },
        } as never,
        commands: {
          run: async () => {
            if (++runs > 1) return "Copied.";
            throw Object.assign(new Error("not granted"), { code: "permission_denied" });
          },
        } as never,
      },
      {},
      {
        say: (text) => said.push(text),
        rootOf: () => DOCS,
        list: async () => [],
        placed: async () => {},
      },
    );
    expect(await drops.fromContainer({ files: [file("/etc/hosts")], folder: WORK })).toBe("copy");
    expect(calls.map((c) => c.method)).toEqual(["cmd.list", "perm.request"]);
    expect(calls[1]?.params).toEqual({
      permission: { permission: "cmd:invoke", ids: [COPY_OUT] },
      reason: `To copy hosts out of its container to ${WORK}`,
    });
    expect(runs).toBe(2);
    expect(String((said.at(-1) as Error)?.message)).toBe("Copied hosts to Work.");
  });
});
