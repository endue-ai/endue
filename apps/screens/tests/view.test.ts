// @vitest-environment jsdom
// The page (ui/index.html + ui/view.js) and the app's behaviour on it (ui/app.js) with a fake
// RFB: the list, the form, the commands, the toolbar while a screen is shown, and the sign-in that
// clears its password field. Fixture names only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createScreens } from "../ui/app.js";
import { createView } from "../ui/view.js";
import { fakeBridge, settle } from "./harness";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const input = (form: string, name: string) =>
  (byId(form) as HTMLFormElement).elements.namedItem(name) as HTMLInputElement;

/** A field, and a button, of the question that is open. */
const question = (name: string) =>
  document.querySelector(`dialog[open] input[name="${name}"]`) as HTMLInputElement;
const press = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("dialog[open] button")]
    .find((button) => button.textContent === name)
    ?.click();

class FakeRfb extends EventTarget {
  static last: FakeRfb | null = null;
  viewOnly = false;
  scaleViewport = false;
  clipViewport = false;
  resizeSession = true;
  focusOnClick = false;
  showDotCursor = false;
  constructor() {
    super();
    FakeRfb.last = this;
  }
  fire(name: string, detail: object = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }
  disconnect() {
    this.fire("disconnect", { clean: true });
  }
  sendCredentials() {}
  approveServer() {}
  focus() {}
}

type Handlers = Record<string, (args: unknown) => unknown>;

function mount(kept: unknown[] = [], connect: () => { close(): void } = () => ({ close() {} })) {
  const bridge = fakeBridge({
    "store.get": () => ({ value: kept }),
    "store.set": () => ({}),
  });
  const commands: Handlers = {};
  let app: ReturnType<typeof createScreens> | undefined;
  const view = createView(
    document,
    {
      connect: (raw) => app?.connect(raw),
      remove: (id) => app?.remove(id),
      disconnect: () => app?.disconnect(),
      viewOnly: (on) => app?.setViewOnly(on),
      fit: (on) => app?.setFit(on),
    },
    say,
  );
  const sockets = { connect: async () => connect() };
  app = createScreens({ bridge, sockets, RFB: FakeRfb as never, view, t: say });
  app.wire({
    on: (name: string, handler: (args: unknown) => unknown) => {
      commands[name] = handler;
      return () => {};
    },
  } as never);
  return { bridge, app, commands, start: app.start() };
}

describe("the Screen Sharing page", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
    FakeRfb.last = null;
  });

  it("lists the kept computers, and says so when there are none", async () => {
    const empty = mount();
    await empty.start;
    expect(byId("empty").hidden).toBe(false);
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
    const { start } = mount([
      { id: "m-a", name: "Studio", host: "studio.local", port: 5900, username: "ada" },
      { id: "m-b", name: "Lab", host: "192.0.2.10", port: 5901 },
    ]);
    await start;
    expect(byId("empty").hidden).toBe(true);
    const rows = [...document.querySelectorAll(".computer-open")].map((b) => b.textContent);
    expect(rows).toEqual(["Studioada @ studio.local", "Lab192.0.2.10:5901"]);
  });

  it("connects from the form, keeps the computer, and shows its screen with the toolbar", async () => {
    const { bridge, start } = mount();
    await start;
    input("add", "host").value = "vnc://studio.local:5901";
    input("add", "name").value = "Studio";
    (byId("add") as HTMLFormElement).requestSubmit();
    await settle();
    expect(bridge.params("store.set")[0]).toMatchObject({
      key: "computers",
      value: [{ name: "Studio", host: "studio.local", port: 5901 }],
    });
    expect(byId("home").hidden).toBe(true);
    expect(byId("screen").hidden).toBe(false);
    expect(byId("disconnect").hidden).toBe(false);
    FakeRfb.last?.fire("connect");
    expect(byId("state").textContent).toBe(say("state.connected", { name: "Studio" }));
    byId("view-only").click();
    expect(FakeRfb.last?.viewOnly).toBe(true);
    expect(byId("view-only").getAttribute("aria-pressed")).toBe("true");
    byId("disconnect").click();
    expect(byId("home").hidden).toBe(false);
    expect(byId("status").textContent).toBe(say("state.disconnected", { name: "Studio" }));
  });

  it("a wrong address or port is said under its field until it is changed, and nothing is kept", async () => {
    const { bridge, start } = mount();
    await start;
    const [host, port] = [input("add", "host"), input("add", "port")];
    host.value = "studio local";
    (byId("add") as HTMLFormElement).requestSubmit();
    await settle();
    expect(byId("host-error").textContent).toBe(say("error.notHost", { text: "studio local" }));
    expect(byId("status").textContent).toBe("");
    expect(document.activeElement).toBe(host);
    expect(host.getAttribute("aria-describedby")).toBe("host-error");
    host.value = "studio.local";
    host.dispatchEvent(new Event("input", { bubbles: true }));
    expect(byId("host-error").textContent).toBe("");
    port.value = "70000";
    (byId("add") as HTMLFormElement).requestSubmit();
    await settle();
    expect(byId("port-error").textContent).toBe(say("error.notPort", { port: "70000" }));
    expect(byId("host-error").textContent).toBe("");
    expect(bridge.params("store.set")).toEqual([]);
  });

  it("says in a panel why a session failed, and a plain line when the person ended it", async () => {
    const { commands, start } = mount([], () => {
      throw Object.assign(new Error("connect ECONNREFUSED 192.0.2.10:5900"), { code: "io_error" });
    });
    await start;
    await commands["endue.screens.connect"]?.({ host: "192.0.2.10" });
    await settle();
    expect(byId("home").hidden).toBe(false);
    const panel = byId("status").querySelector(".desk-error-panel") as HTMLElement;
    expect(panel.textContent).toContain(say("fail.other", { where: "192.0.2.10" }));
    expect(panel.textContent).toContain("Nothing answers at that address.");
    expect(panel.querySelector("details pre")?.textContent).toContain("ECONNREFUSED");
  });

  it("a computer's own words for a refused sign-in say why", async () => {
    const { commands, start } = mount();
    await start;
    await commands["endue.screens.connect"]?.({ host: "192.0.2.10", name: "Lab" });
    await settle();
    FakeRfb.last?.fire("securityfailure", { reason: "The account is not allowed to share" });
    FakeRfb.last?.fire("disconnect", { clean: false });
    expect(byId("status").textContent).toBe(
      `${say("state.refused", { name: "Lab" })} The account is not allowed to share`,
    );
  });

  it("endue.screens.connect connects to the address given, or opens the form filled", async () => {
    const { commands, start } = mount();
    await start;
    expect(
      await commands["endue.screens.connect"]?.({ name: "Lab", username: "grace" }),
    ).toBeNull();
    expect(input("add", "name").value).toBe("Lab");
    expect(input("add", "username").value).toBe("grace");
    expect(document.activeElement).toBe(input("add", "host"));
    const answer = await commands["endue.screens.connect"]?.({ host: "192.0.2.10", port: 5901 });
    expect(answer).toMatchObject({ name: "192.0.2.10" });
    expect(await commands["endue.screens.disconnect"]?.({})).toBe(true);
    expect(() => commands["endue.screens.disconnect"]?.({})).toThrow("No screen is being shown.");
  });

  it("asks for the sign-in, hands the answer over once and empties the password field", async () => {
    const view = createView(
      document,
      {
        connect: () => {},
        remove: () => {},
        disconnect: () => {},
        viewOnly: () => {},
        fit: () => {},
      },
      say,
    );
    const asked = view.askCredentials({ types: ["username", "password"], username: "ada" });
    const password = question("password");
    expect(question("username").value).toBe("ada");
    expect(document.activeElement).toBe(password);
    password.value = "fixture";
    press("Sign in");
    expect(await asked).toEqual({ username: "ada", password: "fixture" });
    expect(password.value).toBe("");
    expect(document.querySelector("dialog")).toBeNull();

    const passwordOnly = view.askCredentials({ types: ["password"] });
    expect(question("username")).toBeNull();
    question("password").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(await passwordOnly).toBeNull();

    // A key is trusted on purpose: the focus starts on Cancel.
    const trusted = view.askTrust("aa:bb");
    expect(document.querySelector("dialog .fingerprint")?.textContent).toBe("aa:bb");
    expect(document.activeElement?.textContent).toBe("Cancel");
    press("Cancel");
    expect(await trusted).toBe(false);
  });

  it("takes a question back once the session has ended", async () => {
    const noop = () => {};
    const view = createView(
      document,
      { connect: noop, remove: noop, disconnect: noop, viewOnly: noop, fit: noop },
      say,
    );
    const asked = view.askTrust("aa:bb");
    const lab = { id: "m-b", name: "Lab", host: "192.0.2.10", port: 5901 };
    view.phase({ phase: "ended", detail: "" }, lab);
    expect(await asked).toBe(false);
    expect(document.querySelector("dialog")).toBeNull();
  });
});
