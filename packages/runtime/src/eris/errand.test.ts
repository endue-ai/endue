// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrainStep } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { windowDocs } from "../surface/window-docs";
import type { WindowPages } from "../surface/window-pages";
import { centre, DWELL_MS, labelOf, mountErrands, nameOf, targetOf, windowOf } from "./errand";
import { doesOf } from "./errand-targets";
import { USE } from "./visiting";

const TOOL: BrainStep = {
  kind: "tool",
  callId: "c1",
  command: "endue.mail.latest",
  provider: "endue.mail",
  title: "Latest mail",
};
const BACK: BrainStep = { ...TOOL, kind: "tool-result", ok: true };

/** An element laid out at `rect` in jsdom, which lays nothing out by itself. */
function at(el: HTMLElement, rect: { left: number; top: number; width: number; height: number }) {
  const box = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
  el.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, toJSON: () => box });
  el.getClientRects = () => [box] as unknown as DOMRectList;
  return el;
}

describe("Eris's errands", () => {
  let shell: HTMLDivElement;
  let store: Store;
  let ctx: ShellCtx;
  /** Each animation's last frame, after its update saw every t it would. */
  const frames: number[] = [];

  /** What follows on every frame: the sparks out on the desk; `frame` runs one. */
  const ticks = new Set<(now: number) => unknown>();
  const frame = () => {
    for (const tick of [...ticks]) tick(0);
  };
  beforeEach(() => {
    ticks.clear();
    frames.length = 0;
    store = new Store(sampleState("en", 0));
    shell = document.createElement("div");
    shell.className = "shell";
    const eris = document.createElement("div");
    eris.className = "eris";
    eris.append(at(document.createElement("div"), { left: 600, top: 40, width: 128, height: 138 }));
    eris.firstElementChild?.classList.add("eris-body");
    shell.append(eris);
    document.body.append(shell);
    ctx = {
      store,
      eris: {
        say: vi.fn(),
        setState: (state: Parameters<ShellCtx["eris"]["setState"]>[0]) =>
          store.set((s) => ({ eris: { ...s.eris, state } })),
      },
      ticker: {
        animate: (ms: number, _ease: unknown, update: (t: number) => void) => {
          update(0.5);
          update(1);
          frames.push(ms);
          return Promise.resolve();
        },
        add: (tick: (now: number) => unknown) => {
          ticks.add(tick);
          tick(0);
          return () => ticks.delete(tick);
        },
      },
      reduced: () => false,
    } as unknown as ShellCtx;
  });

  afterEach(() => shell.remove());

  /** The first spark on the desk, once its errand is drawn: after the line is in her and read. */
  const drawn = async () => {
    await vi.waitFor(() => expect(shell.querySelector(".errand")).not.toBeNull());
    return shell.querySelector<HTMLElement>(".errand");
  };

  it("names an app as people read it", () => {
    expect(nameOf("endue.mail")).toBe("Mail");
    expect(nameOf("example.tool-box")).toBe("Tool Box");
    expect(nameOf("desk")).toBe("Tool");
  });

  it("finds the app's window on screen and skips hidden ones and others' windows", () => {
    const other = at(document.createElement("section"), { left: 0, top: 0, width: 9, height: 9 });
    other.dataset.surface = "endue.mailbox";
    const hidden = document.createElement("section");
    hidden.dataset.surface = "endue.mail";
    const mail = at(document.createElement("section"), {
      left: 100,
      top: 300,
      width: 400,
      height: 300,
    });
    mail.dataset.surface = "endue.mail/main";
    shell.append(other, hidden, mail);
    expect(windowOf(shell, "endue.mail")).toBe(mail);
    expect(windowOf(shell, "endue.notes")).toBeNull();
  });

  it("finds a local agent's screen in its window's own page, at the window's place (ADR 0201)", () => {
    const page = document.implementation.createHTMLDocument("");
    const screen = at(page.createElement("section"), { left: 0, top: 0, width: 800, height: 600 });
    screen.dataset.surface = "local:claude";
    page.body.append(screen);
    const docs = windowDocs((id) =>
      id === "local:claude" ? { x: 300, y: 100, w: 800, h: 600 } : undefined,
    );
    docs.attach({
      watch: (run: (id: string, win: Window) => () => void) => {
        run("local:claude", { document: page } as unknown as Window);
        return () => {};
      },
    } as unknown as WindowPages);
    at(shell, { left: 0, top: 0, width: 1440, height: 900 });
    const step = { provider: "desk", command: "desk.agents.ask" };
    expect(targetOf(shell, step), "not in the desk's page").toBeNull();
    expect(targetOf(shell, step, docs)).toBe(screen);
    expect(centre(screen, shell, docs)).toEqual({ x: 700, y: 400 });
  });

  it("sends a local agent tool to the agent's screen, else to the agent bar's group", () => {
    const step = { provider: "desk", command: "desk.agents.ask" };
    const group = at(document.createElement("div"), { left: 0, top: 200, width: 40, height: 90 });
    group.dataset.localAgents = "";
    shell.append(group);
    expect(targetOf(shell, step)).toBe(group);
    const screen = at(document.createElement("section"), {
      left: 300,
      top: 100,
      width: 800,
      height: 600,
    });
    screen.dataset.surface = "local:claude";
    shell.append(screen);
    expect(targetOf(shell, step)).toBe(screen);
    expect(labelOf(step)).toBe("Agents");
    expect([labelOf(TOOL), doesOf(TOOL)]).toEqual(["Mail", "Latest mail"]);
    // The folder she works in is named in the desk's language, by its title (ADR 0892).
    const work = { ...TOOL, provider: "desk.work", title: "작업 폴더: 명령 실행" };
    expect([labelOf(work), doesOf(work)]).toEqual(["작업 폴더", "명령 실행"]);
    expect(targetOf(shell, TOOL)).toBeNull();
  });

  it("flies from Eris to the app's window, which glows until the spark flies home", async () => {
    const mail = at(document.createElement("section"), {
      left: 100,
      top: 300,
      width: 400,
      height: 300,
    });
    mail.dataset.surface = "endue.mail";
    shell.append(mail);
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    expect(store.get().eris.state).toBe("thinking");
    const errand = await drawn();
    expect(errand?.dataset.provider).toBe("endue.mail");
    expect(errand?.textContent).toBe("MailLatest mail");
    // The spark ends the outbound leg on the window's border where the way from her (664, 109) to
    // its middle (300, 450) crosses its top edge, and the window glows once it is there.
    expect(errand?.style.transform).toContain("translate(460.1px, 300.0px)");
    await vi.waitFor(() => expect(errand?.dataset.leg).toBe("there"));
    expect(mail.classList.contains("is-eris-visiting")).toBe(true);

    errands.step(BACK);
    await errands.finish();
    expect(shell.querySelector(".errand")).toBeNull();
    expect(mail.classList.contains("is-eris-visiting")).toBe(false);
    // She has the answer and reads it until her reply comes. Out, a stay at the window, home.
    expect(store.get().eris.state).toBe("thinking");
    expect(frames).toEqual([640, DWELL_MS, 640]);
  });

  it("the_spark_leads_a_trail_and_keeps_its_timing", async () => {
    const mail = at(document.createElement("section"), {
      left: 100,
      top: 300,
      width: 400,
      height: 300,
    });
    mail.dataset.surface = "endue.mail";
    shell.append(mail);
    /** The followers half way along the first leg. */
    let half: { opacity: string; transform: string }[] = [];
    ctx.ticker.animate = (ms: number, _ease: unknown, update: (t: number) => void) => {
      update(0.5);
      if (!half.length)
        half = [...shell.querySelectorAll<HTMLElement>(".errand-follower")].map((dot) => ({
          opacity: dot.style.opacity,
          transform: dot.style.transform,
        }));
      update(1);
      frames.push(ms);
      return Promise.resolve();
    };
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    await drawn();
    const dots = [...shell.querySelectorAll<HTMLElement>(".errand-follower")];
    expect(dots).toHaveLength(3);
    expect(dots.every((dot) => dot.getAttribute("aria-hidden") === "true")).toBe(true);
    // Fainter the further behind, each on the arc behind the spark.
    expect(half.map((d) => Number(d.opacity))).toEqual([0.55, 0.4, 0.25]);
    expect(new Set(half.map((d) => d.transform)).size).toBe(3);
    // At rest on the window the trail is gone.
    await vi.waitFor(() =>
      expect(shell.querySelector(".errand")?.getAttribute("data-leg")).toBe("there"),
    );
    expect(dots.map((dot) => Number(dot.style.opacity))).toEqual([0, 0, 0]);
    errands.step(BACK);
    await errands.finish();
    expect(shell.querySelector(".errand-follower")).toBeNull();
    // The errand's timing is unchanged (ADR 0271, ADR 0275).
    expect(frames).toEqual([640, DWELL_MS, 640]);
  });

  it("waits beside Eris for an app without a window, and an unanswered errand comes back empty", async () => {
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    // Beside her body's centre (664, 109): 150 px right and 36 px up.
    expect((await drawn())?.style.transform).toContain("translate(814.0px, 73.0px)");
    await errands.finish();
    expect(shell.querySelector(".errand")).toBeNull();
    expect(store.get().eris.state).toBe("oops");
  });

  it("moves nothing with reduced motion", async () => {
    ctx.reduced = () => true;
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    errands.step(BACK);
    await errands.finish();
    expect(frames).toEqual([0, 0, 0]);
  });

  /** A window's section in the desk's page at `rect`, showing `surface` (an app's) all over it. */
  function windowAt(id: string, surface: string, rect: Parameters<typeof at>[1]) {
    const section = at(document.createElement("section"), rect);
    section.className = "surface";
    section.dataset.surface = id;
    const app = at(document.createElement("section"), rect);
    app.dataset.surface = surface;
    section.append(app);
    shell.append(section);
    return section;
  }

  it("goes to every window that shows the app, and lights each window's frame", async () => {
    const inbox = windowAt("w1", "endue.mail", { left: 100, top: 300, width: 400, height: 300 });
    const draft = windowAt("w2", "endue.mail/draft", {
      left: 800,
      top: 200,
      width: 400,
      height: 200,
    });
    windowAt("w3", "endue.notes", { left: 0, top: 0, width: 90, height: 90 });
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    await drawn();
    const sparks = [...shell.querySelectorAll<HTMLElement>(".errand")];
    expect(sparks.map((el) => el.style.transform.split(")")[0])).toEqual([
      "translate(460.1px, 300.0px",
      "translate(824.1px, 200.0px",
    ]);
    // Both windows glow as used once their sparks land, each on its section and in the store the
    // compositor reads.
    await vi.waitFor(() =>
      expect(store.get().erisWindows).toEqual([
        { id: "w1", glow: USE },
        { id: "w2", glow: USE },
      ]),
    );
    expect(inbox.classList.contains("is-eris-visiting")).toBe(true);
    expect(draft.style.getPropertyValue("--eris-glow")).toBe("1");
    // Each spark runs along the thread the thread canvas draws (ADR 0760): none of its own.
    expect(shell.querySelector(".errand-thread")).toBeNull();
    await vi.waitFor(() => expect(sparks.map((el) => el.dataset.leg)).toEqual(["there", "there"]));

    errands.step(BACK);
    await errands.finish();
    expect(shell.querySelector(".errand, .errand-thread")).toBeNull();
    expect(store.get().erisWindows).toEqual([]);
    expect(inbox.classList.contains("is-eris-visiting")).toBe(false);
    expect(store.get().eris.state).toBe("thinking");
  });

  it("finds the window of an app whose section stays in the desk's page (ADR 0201)", async () => {
    const app = at(document.createElement("section"), { left: 0, top: 0, width: 9, height: 9 });
    app.dataset.surface = "endue.mail";
    shell.append(app);
    const placed = { id: "w9", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    store.set((s) => ({ wm: { ...s.wm, windows: { ...s.wm.windows, [s.wm.here]: [placed] } } }));
    mountErrands(() => shell, ctx).step(TOOL);
    await vi.waitFor(() => expect(store.get().erisWindows).toEqual([{ id: "w9", glow: USE }]));
    expect(app.classList.contains("is-eris-visiting"), "the frame glows, not the pane").toBe(false);
  });

  it("flies to the window where it is drawn, not to its app's place kept in the desk's page", async () => {
    // The window lies in a page of its own (ADR 0201): its app's section waits in its group.
    const group = document.createElement("div");
    group.className = "surface-anchor";
    group.dataset.window = "w7";
    const place = at(document.createElement("section"), {
      left: 0,
      top: 0,
      width: 1440,
      height: 30,
    });
    place.dataset.surface = "endue.mail";
    group.append(place);
    shell.append(group);
    at(shell, { left: 0, top: 0, width: 1440, height: 900 });
    const front = [{ id: "w7", rect: { x: 500, y: 200, w: 600, h: 400 }, z: 0 }];
    store.set((s) => ({ wm: { ...s.wm, front } }));
    mountErrands(() => shell, ctx).step(TOOL);
    expect((await drawn())?.style.transform).toContain("translate(706.5px, 200.0px)");
    await vi.waitFor(() => expect(store.get().erisWindows).toEqual([{ id: "w7", glow: USE }]));
  });

  it("finds an app's window the window manager places whose page this one cannot read (the app)", async () => {
    at(shell, { left: 0, top: 0, width: 1440, height: 900 });
    const placed = { id: "w5", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    const front = [{ id: "w5", rect: { x: 200, y: 100, w: 400, h: 300 }, z: 0 }];
    store.set((s) => ({
      wm: { ...s.wm, front, windows: { ...s.wm.windows, [s.wm.here]: [placed] } },
    }));
    mountErrands(() => shell, ctx).step(TOOL);
    // To the border of where the window is drawn, its right edge facing her, and lit once the
    // spark is there.
    expect((await drawn())?.style.transform).toContain("translate(600.0px, 143.2px)");
    await vi.waitFor(() => expect(store.get().erisWindows).toEqual([{ id: "w5", glow: USE }]));
  });

  it("with reduced motion the windows light up and the label waits beside her", async () => {
    ctx.reduced = () => true;
    windowAt("w1", "endue.mail", { left: 100, top: 300, width: 400, height: 300 });
    const errands = mountErrands(() => shell, ctx);
    errands.ask(Promise.resolve());
    errands.step(TOOL);
    expect((await drawn())?.style.transform).toContain("translate(814.0px, 73.0px)");
    expect(store.get().erisWindows).toEqual([{ id: "w1", glow: USE }]);
    errands.step(BACK);
    await errands.finish();
    expect(store.get().erisWindows).toEqual([]);
  });

  it("holds her threads while a line comes in and she reads it, and lets go of it when she goes", async () => {
    const errands = mountErrands(() => shell, ctx);
    let arrive = () => {};
    errands.ask(new Promise<void>((resolve) => (arrive = resolve)));
    expect(store.get().erisReading).toBe(1);
    arrive();
    await vi.waitFor(() => expect(store.get().erisReading).toBe(0));
    errands.ask(new Promise<void>(() => {}));
    expect(store.get().erisReading).toBe(1);
    errands.dispose();
    expect(store.get().erisReading).toBe(0);
  });

  it("keeps the spark on the window's border as the window moves and the desk pans", async () => {
    const mail = windowAt("w1", "endue.mail", { left: 100, top: 300, width: 400, height: 300 });
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    const spark = await drawn();
    await vi.waitFor(() => expect(spark?.dataset.leg).toBe("there"));
    expect(spark?.style.transform).toContain("translate(460.1px, 300.0px)");
    // The person drags the window down and to the right: its top edge is where she meets it now.
    at(mail, { left: 700, top: 400, width: 400, height: 300 });
    frame();
    expect(spark?.style.transform).toContain("translate(819.7px, 400.0px)");
    // The desk pans and so does she: the spark is still on the window's border.
    at(mail, { left: 200, top: 500, width: 400, height: 300 });
    const body = shell.querySelector<HTMLElement>(".eris-body");
    if (body) at(body, { left: 100, top: 40, width: 128, height: 138 });
    frame();
    // Her middle (164, 109): she meets the window on its top edge, to the left of its middle.
    expect(spark?.style.transform).toContain("translate(334.6px, 500.0px)");
    errands.step(BACK);
    await errands.finish();
    expect(shell.querySelector(".errand")).toBeNull();
  });

  it("a desk that goes takes its sparks and lights with it", async () => {
    windowAt("w1", "endue.mail", { left: 100, top: 300, width: 400, height: 300 });
    const errands = mountErrands(() => shell, ctx);
    errands.step(TOOL);
    await drawn();
    errands.dispose();
    expect(shell.querySelector(".errand")).toBeNull();
    await vi.waitFor(() => expect(store.get().erisWindows).toEqual([]));
  });
});
