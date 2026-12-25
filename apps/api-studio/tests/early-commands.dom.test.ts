// @vitest-environment jsdom
// What the desk asks as it opens the app comes before the kept collections are read: it waits for
// them. Answered before, a saved request was not found, and an import saved the list of open
// collections with its own alone. A folder still being read keeps its place in that list too.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requestFile, text } from "../ui/collection-fs.js";
import type { Collections } from "../ui/collections.js";
import { newRequest } from "../ui/model.js";
import { openStudio } from "../ui/start.js";
import { fsBridge } from "./fs-bridge";
import { speak } from "./words";

speak();

let files: Awaited<ReturnType<typeof fsBridge>>;
beforeEach(async () => {
  Element.prototype.scrollIntoView = () => {};
  files = await fsBridge();
  document.body.replaceChildren();
  for (const [folder, name] of [
    ["shop", "Read things"],
    ["bank", "Pay"],
  ] as const) {
    const write = (path: string, content: string) =>
      files.call("fs.write", { path: `~/${folder}/${path}`, content, createDirs: true });
    await write("collection.json", JSON.stringify({ name: folder }));
    await write(
      "one.request.json",
      text(requestFile(newRequest({ name, url: "https://x.test/" }))),
    );
  }
  await files.call("fs.write", {
    path: "~/api.json",
    content: JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Weather", version: "1" },
      servers: [{ url: "https://weather.test" }],
      paths: { "/now": { get: { summary: "Now", responses: {} } } },
    }),
  });
  await files.call("store.set", { key: "collections", value: ["~/shop", "~/bank"] });
});
afterEach(() => files.cleanup());

const kept = async () => (await files.call("store.get", { key: "collections" })) as unknown;

/** The app on its page, with `call` answering the bridge, and a way to run its commands. */
function open(call: typeof files.call = files.call) {
  const handlers = new Map<string, (args: unknown) => unknown>();
  const on = (name: string, handler: (args: unknown) => unknown) => {
    handlers.set(name, handler);
    return () => handlers.delete(name);
  };
  const ctx = {
    appId: "endue.api-studio",
    bridge: { ...files, call },
    state: { get: () => undefined, set: () => {} },
    commands: { on },
    surface: {},
  };
  const app = openStudio(ctx as never, document);
  const run = async (name: string, args: unknown) =>
    handlers.get(`endue.api-studio.${name}`)?.(args);
  return { ...app, run };
}

describe("a command that opens the app", () => {
  it("finds a request saved in a collection kept open", async () => {
    const { run, ready } = open();
    expect(await run("open", { request: "Pay" })).toEqual({ opened: "Pay" });
    await ready;
  });

  it("imports a description beside the collections kept open", async () => {
    const { run, ready } = open();
    await run("import", { path: "~/api.json", kind: "openapi" });
    await ready;
    expect(await kept()).toEqual({ value: ["~/shop", "~/bank", expect.stringMatching(/weather/)] });
  });
});

it("a collection opened by hand keeps the ones whose folders are still being read", async () => {
  let allow = () => {};
  const asked = new Promise<void>((resolve) => {
    allow = resolve;
  });
  // The person has not answered yet whether the app may read ~/bank.
  const { studio, ready } = open(async (method, params) => {
    if (method.startsWith("fs.") && String(params.path).startsWith("~/bank")) await asked;
    return files.call(method, params);
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const S = studio.S as typeof studio.S & { collections: Collections };
  await S.collections.create("~", "Garden");
  expect(await kept()).toEqual({ value: ["~/shop", "~/bank", "~/garden"] });
  allow();
  await ready;
  expect(S.collections.list.map((c) => c.path)).toEqual(["~/shop", "~/bank", "~/garden"]);
  await S.collections.close("~/shop");
  expect(await kept()).toEqual({ value: ["~/bank", "~/garden"] });
});
