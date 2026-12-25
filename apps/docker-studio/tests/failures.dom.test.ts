// @vitest-environment jsdom
// What a part of the window says when docker did not answer it: why, in the place of what it would
// have shown, with Try again where it can be read again.
import { beforeAll, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { DockerError } from "../ui/run.js";
import { createExecView } from "../ui/tab-exec.js";
import { createContexts } from "../ui/view-contexts.js";
import { createHub } from "../ui/view-hub.js";
import { useMessages } from "../ui/words.js";
import { say, words } from "./words";

beforeAll(async () => useMessages(await words()));

const denied = () =>
  new DockerError("Could not run docker.", {
    kind: "denied",
    fault: "spawnFailed",
    cause: new StubError("permission_denied", "proc:spawn is not granted"),
  });
const panelOf = (root: ParentNode) => root.querySelector(".desk-error-panel:not([hidden])");
const again = (root: ParentNode) =>
  [...(panelOf(root)?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Try again");

it("a shell that did not open says why under the bar, and opens on Try again", async () => {
  const stream = vi
    .fn(async (..._args: unknown[]) => ({ procId: "p-1", stop() {}, write: async () => {} }))
    .mockRejectedValueOnce(denied());
  const app = {
    prefs: (_name: string, defaults: unknown) => defaults,
    settings: { shell: "/bin/sh" },
    runner: { stream },
    // biome-ignore lint/suspicious/noExplicitAny: the few parts of the studio the tab uses
  } as any;
  const web = { id: "a".repeat(64), name: "web", state: "running", workdir: "/" };
  const { element } = createExecView(app, web as Parameters<typeof createExecView>[1]);
  await vi.waitFor(() => expect(panelOf(element)).not.toBeNull());
  expect(panelOf(element)?.textContent).toContain(say("error.spawnFailed"));
  expect(panelOf(element)?.textContent).toContain("Allow it in Permissions");
  expect(panelOf(element)?.querySelector("p")?.textContent).not.toContain("permission_denied");
  again(element)?.click();
  await vi.waitFor(() => expect(element.querySelector(".live-dot")).not.toBeNull());
  expect(panelOf(element)).toBeNull();
});

it("a context that does not answer says so on its card, over what docker said", async () => {
  const contexts = [{ name: "build-box", endpoint: "ssh://build@10.0.0.4", current: false }];
  const app = {
    store: { state: { contexts, context: "" } },
    engine: { load: async () => {} },
    runner: {
      run: async () => {
        throw new DockerError("Ssh: connect to host 10.0.0.4 port 22: No route to host.");
      },
    },
    // biome-ignore lint/suspicious/noExplicitAny: the few parts of the studio the page uses
  } as any;
  const { element } = createContexts(app);
  const check = [...element.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(say("contexts.check")),
  );
  check?.click();
  await vi.waitFor(() => expect(panelOf(element)).not.toBeNull());
  expect(panelOf(element)?.textContent).toContain(say("contexts.noAnswer", { name: "build-box" }));
  expect(panelOf(element)?.textContent).toContain("No route to host");
});

it("a registry that was not searched says why in the results' place, and is searched again", async () => {
  vi.useFakeTimers();
  try {
    const docker = vi
      .fn(async () => ({ stdout: "", stderr: "" }))
      .mockRejectedValueOnce(new DockerError("Net/http: TLS handshake timeout."));
    const app = {
      docker,
      store: { state: { images: [], containers: [] } },
      dialogs: {},
      // biome-ignore lint/suspicious/noExplicitAny: the few parts of the studio the page uses
    } as any;
    const { element } = createHub(app);
    const box = element.querySelector("input") as HTMLInputElement;
    box.value = "postgres";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(400);
    expect(panelOf(element)?.textContent).toContain(say("hub.searchFailed"));
    expect(element.querySelector(".hub-status")?.textContent).toBe("");
    again(element)?.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(docker).toHaveBeenCalledTimes(2);
    expect(panelOf(element)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
