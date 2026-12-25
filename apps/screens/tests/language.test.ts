// Screen Sharing speaks the desk's language and follows a change of it while open: the fixed words,
// the kept computers' buttons, the state line and the status line; what was typed stays.
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createScreens } from "../ui/app.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { fakeBridge, settle } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const input = (form: string, name: string) =>
  (byId(form) as HTMLFormElement).elements.namedItem(name) as HTMLInputElement;

class FakeRfb extends EventTarget {
  static last: FakeRfb | null = null;
  constructor() {
    super();
    FakeRfb.last = this;
  }
  disconnect() {
    this.dispatchEvent(new CustomEvent("disconnect", { detail: { clean: true } }));
  }
  focus() {}
}

describe("the Screen Sharing page's language", () => {
  it("words the page in the desk's language, and again when it changes, keeping what was typed", async () => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
    let say = sayIn("ko");
    const t = (id: string, params?: Record<string, string | number>) => say(id, params);
    const bridge = fakeBridge({
      "store.get": () => ({
        value: [{ id: "m-a", name: "Studio", host: "studio.local", port: 5900 }],
      }),
      "store.set": () => ({}),
    });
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
      t,
    );
    app = createScreens({
      bridge,
      sockets: { connect: async () => ({ close() {} }) },
      RFB: FakeRfb as never,
      view,
      t,
    });
    const speak = () => {
      label(document, t);
      view.speak();
    };
    speak();
    await app.start();

    expect(byId("computers-title").textContent).toBe(say("computers.title"));
    expect(input("add", "host").getAttribute("placeholder")).toBe(say("add.addressExample"));
    expect(byId("add").querySelector("label span")?.textContent).toBe(say("add.address"));
    expect(document.querySelector(".computer-remove")?.getAttribute("aria-label")).toBe(
      say("computer.removeNamed", { name: "Studio" }),
    );
    input("add", "host").value = "typed.local";
    input("add", "name").value = "Typed";

    input("add", "host").value = "studio local";
    (byId("add") as HTMLFormElement).requestSubmit();
    await settle();
    expect(byId("host-error").textContent).toBe(say("error.notHost", { text: "studio local" }));

    say = sayIn("de");
    speak();
    expect(byId("computers-title").textContent).toBe(say("computers.title"));
    expect(document.querySelector(".computer-remove")?.textContent).toBe(say("computer.remove"));
    expect(byId("host-error").textContent).toBe(say("error.notHost", { text: "studio local" }));
    expect(input("add", "host").value).toBe("studio local");
    expect(input("add", "name").value).toBe("Typed");
    expect(document.title).toBe(say("title"));

    byId("computers").querySelector<HTMLElement>(".computer-open")?.click();
    await settle();
    FakeRfb.last?.dispatchEvent(new CustomEvent("connect"));
    expect(byId("state").textContent).toBe(say("state.connected", { name: "Studio" }));
    say = sayIn("ja");
    speak();
    expect(byId("state").textContent).toBe(say("state.connected", { name: "Studio" }));
    byId("disconnect").click();
    expect(byId("status").textContent).toBe(say("state.disconnected", { name: "Studio" }));
    say = sayIn("fr");
    speak();
    expect(byId("status").textContent).toBe(say("state.disconnected", { name: "Studio" }));
    expect(byId("title").textContent).toBe(say("title"));
  });
});
