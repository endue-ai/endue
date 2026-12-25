// Whom desk.views' calls are made for (ADR 0948): a saved view by its id, and the app that supplies
// it when one does, so the core checks that app too; a view handed inline by whoever handed it; and
// the engine's own affordances by the engine. A refusal of an app's view names the app and offers
// no Ask for access, which would ask for desk.views instead.
import { describe, expect, it } from "vitest";
import {
  FIXTURE_CONNECTOR,
  StubError,
  type View,
  type ViewFor,
} from "../../../packages/bridge/src/index";
import { mount } from "./harness";
import { say } from "./say";

const WEEK: View = {
  id: "example.week",
  version: "0.1.0",
  title: "Week",
  layout: {
    type: "list",
    title: "Tasks",
    binding: { kinds: ["task"], sources: [FIXTURE_CONNECTOR] },
    fields: [{ value: "{title}" }],
    actions: [{ title: "Archive", command: "acme.tasks.archive" }],
  },
};
const SUPPLIED: ViewFor = { id: "example.week", app: "example.week" };
/** view.get answering WEEK as the app example.week supplies it. */
const supplied = {
  "view.get": () => ({ view: WEEK, source: "app" as const, app: "example.week" }),
};

/** The view every call of `method` named. */
const named = (m: Awaited<ReturnType<typeof mount>>, method: string) =>
  m.params(method).map((params) => (params as { view?: unknown }).view);

describe("a view desk.views draws", () => {
  it("names the person's saved view by its id alone on its queries and subscriptions", async () => {
    const m = await mount({ views: [WEEK] });
    await m.open({ id: "example.week" });
    expect(named(m, "data.query")).toEqual([{ id: "example.week" }]);
    expect(named(m, "data.subscribe")).toEqual([{ id: "example.week" }]);
  });

  it("names an app's view with its app on queries, subscriptions, actions and links", async () => {
    const m = await mount({
      views: [WEEK],
      handlers: supplied,
      commands: { "acme.tasks.archive": () => ({}) },
    });
    await m.open({ id: "example.week" });
    expect(named(m, "data.query")).toEqual([SUPPLIED]);
    expect(named(m, "data.subscribe")).toEqual([SUPPLIED]);
    const [tasks] = m.shown();
    const item = tasks?.items[0];
    const key = `${item?.source.connector}/${item?.source.instance}/${item?.id}`;
    await m.engine.activate(tasks?.path ?? "", key);
    await m.engine.link("https://example.com/item");
    await m.settle();
    const invoked = m.host.calls
      .filter((call) => call.method === "cmd.invoke")
      .map((call) => call.params as { id: string; view?: unknown });
    expect(invoked.find((call) => call.id === "acme.tasks.archive")?.view).toEqual(SUPPLIED);
    // The link opens for the view it is in; the run of the engine's own command is its own.
    expect(invoked.find((call) => call.id === "desk.views.open-original")?.view).toEqual({
      by: "desk.views",
    });
    expect(named(m, "shell.open")).toEqual([SUPPLIED]);
  });

  it("says an app's view may not read its items, with no Ask for access", async () => {
    const m = await mount({
      views: [WEEK],
      handlers: {
        ...supplied,
        "data.query": () => {
          throw new StubError("permission_denied", "example.week supplies view example.week");
        },
      },
    });
    await m.open({ id: "example.week" });
    const [tasks] = m.shown();
    expect(tasks).toMatchObject({ state: "denied", supplied: "example.week" });
    expect(tasks?.scope).toBeUndefined();
    expect(tasks?.message).toBe(say("state.supplied", { app: "example.week" }));
  });

  it("names a view handed inline by whoever handed it", async () => {
    const m = await mount({ views: [WEEK] });
    void m.host.invoke("desk.views.preview", { view: { ...WEEK, id: "eris.week" } });
    await m.settle();
    expect(named(m, "data.query")).toEqual([{ by: "desk" }]);
  });

  it("names the saved view it reads for desk.views.read, an app's with its app", async () => {
    const m = await mount({ views: [WEEK], handlers: supplied });
    await m.host.invoke("desk.views.read", { id: "example.week" });
    expect(named(m, "data.query")).toEqual([SUPPLIED]);
  });

  it("a view saved again is read again for whom it was opened for", async () => {
    const m = await mount({
      views: [WEEK],
      commands: { "acme.tasks.archive": () => ({}) },
    });
    /** Run the first item's action; answer the caller it ran made for. */
    const archive = async () => {
      const [tasks] = m.shown();
      const item = tasks?.items[0];
      const key = `${item?.source.connector}/${item?.source.instance}/${item?.id}`;
      await m.engine.activate(tasks?.path ?? "", key);
      await m.settle();
      return m.host.calls
        .filter((call) => call.method === "cmd.invoke")
        .map((call) => call.params as { id: string; onBehalfOf?: string })
        .filter((call) => call.id === "acme.tasks.archive")
        .at(-1)?.onBehalfOf;
    };
    // Opened by another app: its actions run made for that app.
    await m.host.call(
      "cmd.invoke",
      {
        id: "desk.views.open",
        args: { id: "example.week" },
        scope: { permission: "cmd:invoke", ids: ["desk.views.open"] },
      },
      "example.opener",
    );
    await m.settle();
    expect(await archive()).toBe("example.opener");
    m.host.emit({ event: "view.changed", data: { id: "example.week", change: "saved" } });
    await m.settle();
    expect(named(m, "data.query")).toEqual([{ id: "example.week" }, { id: "example.week" }]);
    expect(await archive()).toBe("example.opener");
  });
});
