// What a person reads when an action, a source, a link or the view itself does not work: what did not
// happen and why, never a method and a code. What they stopped themselves is not said.
import { describe, expect, it } from "vitest";
import { FIXTURE_CONNECTOR, StubError, type View } from "../../../packages/bridge/src/index";
import { mount } from "./harness";

const list = (over: Partial<View> = {}): View => ({
  id: "test.tasks",
  version: "0.1.0",
  title: "Tasks",
  layout: {
    type: "list",
    title: "Tasks",
    binding: { kinds: ["task"], sources: [FIXTURE_CONNECTOR] },
    fields: [{ value: "{title}" }],
    actions: [{ title: "Archive", command: "acme.tasks.archive" }],
  },
  ...over,
});

/** The view open, and its first item's action run with a command that answers with `fail`. */
async function acted(fail: () => never) {
  const m = await mount({ views: [list()], commands: { "acme.tasks.archive": fail } });
  await m.open({ id: "test.tasks" });
  const [tasks] = m.shown();
  const key = `${tasks?.items[0]?.source.connector}/${tasks?.items[0]?.source.instance}/${tasks?.items[0]?.id}`;
  await m.engine.activate(tasks?.path ?? "", key);
  await m.settle();
  return m;
}

describe("a failure in a view", () => {
  it("an action says what did not work and why", async () => {
    const failed = await acted(() => {
      throw new Error("The archive is full.");
    });
    expect(failed.host.ran.at(-1)?.name).toBe("acme.tasks.archive");
    expect(failed.view.toasts).toEqual(["Archive did not work. The archive is full."]);
    const refused = await acted(() => {
      throw new StubError("permission_denied", "cmd.invoke: permission_denied: no grant");
    });
    expect(refused.view.toasts).toEqual([
      "Archive did not work. Permission to do this has not been given.",
    ]);
  });

  it("a source that does not reconnect says why, unless the person stopped it", async () => {
    let code = "offline";
    const requires = { tasks: { kinds: ["task" as const] } };
    const binding = { kinds: ["task" as const], sources: ["$tasks"] };
    const m = await mount({
      views: [list({ requires, layout: { type: "list", title: "Tasks", binding } })],
      handlers: {
        "connector.sync": () => {
          throw new StubError(code as "offline", "no route to host");
        },
      },
    });
    await m.open({ id: "test.tasks" });
    const [tasks] = m.shown();
    await m.engine.reconnect(tasks?.path ?? "");
    await m.settle();
    const said = ["The source did not reconnect. The service could not be reached."];
    expect(m.view.toasts).toEqual(said);
    code = "cancelled";
    await m.engine.reconnect(tasks?.path ?? "");
    await m.settle();
    expect(m.params("connector.sync")).toHaveLength(2);
    expect(m.view.toasts).toEqual(said);
  });

  it("connectors that do not open say why, and the component stays as it was", async () => {
    const m = await mount({
      views: [list()],
      commands: {
        "desk.connectors.open": () => {
          throw new StubError("offline", "no route to host");
        },
      },
    });
    await m.open({ id: "test.tasks" });
    const [tasks] = m.shown();
    await m.engine.connect(tasks?.path ?? "");
    await m.settle();
    expect(m.view.toasts).toEqual([
      "The connectors did not open. The service could not be reached.",
    ]);
    expect(m.shown()[0]).toEqual(tasks);
  });

  it("a view that is not there and one that cannot be read are told apart", async () => {
    const m = await mount({
      handlers: {
        "view.get": () => {
          throw new StubError("io_error", "view.get: io_error: Input/output error (os error 5)");
        },
      },
    });
    const open = { id: "test.tasks" };
    await expect(m.host.invoke("desk.views.open", open)).rejects.toThrow(
      "The view test.tasks could not be read. The system reported a read or write error.",
    );
    const none = await mount();
    await expect(none.host.invoke("desk.views.open", open)).rejects.toThrow(
      "There is no view test.tasks.",
    );
    expect(none.view.drawn).toEqual([]);
  });
});
