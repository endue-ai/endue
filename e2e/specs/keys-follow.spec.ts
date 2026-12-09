// The keys follow the window in use (issues 158 #10, 159 #2 #5 #6, 160 #11, 162 #6 #7; ADR 0192).
// The window desk.windows.list marks in use has the keys without a click after Ctrl+Tab, a title
// drag, a command that shows a window, a file that opens, a permission question and the palette
// closing, and a press on a divider or on a desk button gives them to no window lying under it.
// What is typed right after ⌘K waits for the palette to have the keys, none of it lost.
// The Default profile's Terminal, whose shell starts in HOME, shows where the keys went: a `touch`
// typed without a click makes its file there. The pointer and the keys are winit's, fed to the
// compositor window (support/compositor.ts): the screen may be locked. e2e.ask (wdio.conf.ts) asks
// for a folder, which brings up the permission question.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser, expect } from "@wdio/globals";
import { click, feed, inputState, inSurface, keyPress, shellCommand } from "../support/compositor";
import { inFrame, press, shellReady } from "../support/desk";
import { HOME_VAR } from "../support/driver";
import { openFile } from "../support/files";
import { bodyAt, drag, drawerButtonAt, release, titleAt } from "../support/gestures";
import { inWindowPage } from "../support/pages";
import { deskNow, inUse, openApps, rectOf, run, windowNow, windowUntil } from "../support/windows";

const TERMINAL = "endue.terminal";
const TERMINAL_HOST = "main.endue-terminal";
const PALETTE = "main.desk-palette";
const PERMISSIONS = "endue.permissions";
/** A 1×1 PNG: the images the Images app walks. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const MOD = process.platform === "darwin" ? { meta: true } : { ctrl: true };

const home = () => {
  const dir = process.env[HOME_VAR];
  if (!dir) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  return dir;
};

/** Poll `test` every 100 ms until it holds; past `ms`, fail saying `what`. */
async function holds(test: () => Promise<boolean> | boolean, what: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(what);
    await browser.pause(100);
  }
}

const focused = async () => (await inputState()).focused;

/** A chord through the compositor: `mods` held around one key. */
const chord = (mods: Record<string, boolean>, key: string, code: string, text?: string) =>
  feed([{ type: "modifiers", ...mods }, ...keyPress(key, code, text), { type: "modifiers" }]);

/** Type `text` and Enter one key at a time, as a hand does: a burst can reach a shell out of order. */
async function typeLine(text: string): Promise<void> {
  for (const ch of text) {
    const code = ch === " " ? "Space" : `Key${ch.toUpperCase()}`;
    await feed(keyPress(ch, code, ch));
    await browser.pause(15);
  }
  await feed(keyPress("Enter", "Enter"));
}

/** The keys reach the Terminal: a line typed without a click makes its file in HOME. */
async function keysReachTerminal(name: string, after: string): Promise<void> {
  await holds(async () => (await focused()) === TERMINAL_HOST, `${after}: no keys in the Terminal`);
  await typeLine(`touch ${name}`);
  await holds(
    () => existsSync(join(home(), name)),
    `${after}: what was typed never reached the Terminal's shell (no ~/${name})`,
  );
}

/** Make `id` the window in use by command, and wait until its surface has the keys. */
async function use(id: string, host: string): Promise<void> {
  await run("desk.windows.focus", { window: id });
  await windowUntil(id, (w) => w.focused === true, "in use");
  await holds(async () => (await focused()) === host, `${id} in use, without the keys`);
}

/** Bring `id` to the front by command and press its body, which gives its surface the keys. */
async function pressInto(id: string, host: string): Promise<void> {
  await run("desk.windows.focus", { window: id });
  const w = await windowUntil(id, (w) => w.focused === true, "in use");
  const at = bodyAt(rectOf(w));
  await click([at.x, at.y]);
  await holds(async () => (await focused()) === host, `a press in ${id} left it without the keys`);
}

/**
 * App surfaces other than `own` that lie under window `w`'s body at x, each with a y where they
 * do: what a press there would reach if the window let it through.
 */
async function surfacesUnder(
  x: number,
  w: { y: number; h: number },
  own: string,
): Promise<Array<[string, number]>> {
  type Placed = { rect: number[] | null };
  const { surfaces } = await shellCommand<{ surfaces: Record<string, Placed> }>("compositor_stats");
  return Object.entries(surfaces).flatMap(([host, { rect }]): Array<[string, number]> => {
    const [left = 0, top = 0, width = 0, height = 0] = rect ?? [];
    const y = Math.max(top, w.y + 60) + 10;
    const lies = x > left && x < left + width && y < Math.min(top + height, w.y + w.h - 10);
    return host !== own && host.startsWith("main.endue-") && lies ? [[host, y]] : [];
  });
}

/** The surfaces the windows show, by host: the keys may be with none of them but the one in use. */
const windowHosts = async () =>
  (await deskNow()).windows.flatMap((w) =>
    w.panes.flatMap((p) => (p.app ? [`main.${p.app.replace(".", "-")}`] : [])),
  );

describe("keys follow the window in use", () => {
  before(async () => {
    await shellReady();
    await openApps("endue.chat", "endue.git", "e2e.ask", TERMINAL);
    await feed([{ type: "windowFocused", focused: true }]);
    await holds(async () => inUse(await deskNow())?.id === TERMINAL, "no Terminal in use");
  });

  it("Ctrl+Tab to the Terminal: what is typed reaches its shell", async () => {
    await use("endue.chat", "main.endue-chat");
    for (let presses = 0; presses < 30; presses++) {
      if (inUse(await deskNow())?.id === TERMINAL) break;
      await chord({ ctrl: true }, "Tab", "Tab", "\t");
      await browser.pause(300);
    }
    expect(inUse(await deskNow())?.id).toBe(TERMINAL);
    await keysReachTerminal("afterctrltab", "Ctrl+Tab");
  });

  it("a title drag keeps the keys with the window dragged", async () => {
    const before = await windowNow(TERMINAL);
    const from = titleAt(rectOf(before));
    await drag(from, { x: from.x + 30, y: from.y + 20 });
    await windowUntil(TERMINAL, (w) => w.x !== before.x || w.y !== before.y, "moved by its title");
    await keysReachTerminal("aftertitledrag", "a title drag");
  });

  it("the palette closing gives the keys back to the window that had them", async () => {
    await chord(MOD, "k", "KeyK", "k");
    await holds(async () => (await focused()) === PALETTE, "the palette never had the keys");
    await feed(keyPress("Escape", "Escape"));
    await keysReachTerminal("afterpalette", "the palette closing");
  });

  it("what is typed right after ⌘K reaches the palette's field whole, and none of it the Terminal", async () => {
    await holds(async () => (await focused()) === TERMINAL_HOST, "no keys in the Terminal");
    const terminal = async () => ((await run("endue.terminal.output")) as { text: string }).text;
    const before = await terminal();
    // ⌘K, then a word typed 10 ms apart: the palette takes the keys only once it is shown, and
    // until then they wait for the desk to say so instead of reaching the Terminal's shell.
    const word = "zqxjv";
    await chord(MOD, "k", "KeyK", "k");
    for (const ch of word) {
      await feed(keyPress(ch, `Key${ch.toUpperCase()}`, ch));
      await browser.pause(10);
    }
    const query = () =>
      browser.execute(
        () => document.querySelector<HTMLInputElement>("[data-testid=query]")?.value ?? null,
      );
    // What the field reads once it reads the word, or after 5 s: what it got of it.
    const read = await inFrame("desk.palette", async () => {
      await browser
        .waitUntil(async () => (await query()) === word, { timeout: 5_000 })
        .catch(() => {});
      return query();
    });
    expect(read).toBe(word);
    expect(await focused()).toBe(PALETTE);
    // What the shell printed since got none of it (its tail is far from the 4000 characters the
    // command keeps).
    const after = await terminal();
    let same = 0;
    while (same < before.length && before[same] === after[same]) same++;
    expect(after.slice(same)).not.toMatch(/[zqxjv]/);
    await feed(keyPress("Escape", "Escape"));
    await holds(async () => (await focused()) === TERMINAL_HOST, "the keys never went back");
  });

  it("a command that shows a window gives it the keys", async () => {
    await run("desk.windows.focus", { window: "endue.git" });
    await holds(async () => (await focused()) === "main.endue-git", "Switch to window: Git");
    await run("desk.display.show", { app: TERMINAL });
    await keysReachTerminal("aftershow", "desk.display.show");
  });

  it("a file that opens has the keys: Images walks its folder key after key", async () => {
    const pics = join(home(), "pics");
    mkdirSync(pics, { recursive: true });
    for (const name of ["a", "b", "c"]) writeFileSync(join(pics, `${name}.png`), PNG, "base64");
    await openFile(join(pics, "a.png"));
    await holds(async () => (await focused()) === "main.endue-images", "the image has no keys");
    const showing = async (name: string) => {
      const buffers = (await run("desk.buffers.list")) as Array<{ path?: string; app?: string }>;
      const images = buffers.filter((b) => b.app === "endue.images" && b.path);
      // A step first opens the new buffer, then displays it and closes the previous buffer.
      if (images.length !== 1 || !images[0]?.path?.endsWith(`/${name}`)) return false;
      return (
        (await inSurface<string>(
          "main.endue-images",
          "document.getElementById('name')?.textContent",
        )) === name
      );
    };
    await holds(() => showing("a.png"), "Images did not finish opening a.png");
    for (const next of ["b.png", "c.png"]) {
      await feed(keyPress("ArrowRight", "ArrowRight"));
      await holds(() => showing(next), `ArrowRight never showed ${next}`);
      expect(await focused()).toBe("main.endue-images");
    }
  });

  it("a permission question has the keys: Escape answers it, and they go back", async () => {
    await use("e2e.ask", "main.e2e-ask");
    const back = inUse(await deskNow())?.id;
    await inFrame("e2e.ask", () => press('button[data-folder="~/Pictures/2025"]'));
    // The question is endue.permissions' overlay (ADR 0190), whatever its surface is called.
    let question = "";
    await holds(async () => {
      question = (await focused()) ?? "";
      return /\.endue-permissions$/.test(question);
    }, "the question never had the keys");
    // Its page shows it with its own focus on Don't allow before a key can answer it.
    await holds(
      async () =>
        (await inFrame(PERMISSIONS, () =>
          browser.execute(
            () =>
              document.hasFocus() &&
              document.activeElement?.textContent === "Don't allow" &&
              // Keys answer it only after its arming delay (ADR 0335).
              document.querySelector("#prompt[data-armed]") !== null,
          ),
        )) === true,
      "the question's page never had its focus on Don't allow, armed",
    );
    await feed(keyPress("Escape", "Escape"));
    await holds(
      async () =>
        (
          await inFrame("e2e.ask", () =>
            browser.execute(() => document.querySelector("[data-testid=answers]")?.textContent),
          )
        )?.includes('~/Pictures/2025: {"granted":false') === true,
      "Escape never answered the question",
    );
    // Answered, the keys go back to the window in use.
    await holds(
      async () => (await focused()) !== question && inUse(await deskNow())?.id === back,
      "the keys stayed with the answered question",
    );
  });

  it("a press on the Drawer button or on Tile gives the keys to no window lying under it", async () => {
    // The desk's buttons are parts of the system layer (ADR 0167): this guards the keys after them.
    await pressInto(TERMINAL, TERMINAL_HOST);
    const screen = (await deskNow()).screen;
    const drawer = drawerButtonAt(screen);
    await click([drawer.x, drawer.y]);
    await browser.pause(400);
    const others = (await windowHosts()).filter((h) => h !== TERMINAL_HOST);
    expect(others).not.toContain(await focused());
    await feed(keyPress("Escape", "Escape"));
    const middleOf = (selector: string) =>
      browser.execute((selector: string) => {
        const r = document.querySelector(selector)?.getBoundingClientRect();
        return r ? [r.x + r.width / 2, r.y + r.height / 2] : null;
      }, selector);
    // Tile is one of the actions the rail's Arrange button shows.
    const arrange = await middleOf('.rail [data-rail="arrange"]');
    if (!arrange) throw new Error("no Arrange button");
    await click(arrange as [number, number]);
    await browser.waitUntil(async () => (await middleOf('button[data-arrange="tile"]')) !== null, {
      timeoutMsg: "the Arrange actions never showed",
    });
    const tile = await middleOf('button[data-arrange="tile"]');
    if (!tile) throw new Error("no Tile windows button");
    await click(tile as [number, number]);
    await browser.pause(600);
    const now = inUse(await deskNow())?.id;
    const notInUse = (await windowHosts()).filter((h) => h !== `main.${now?.replace(".", "-")}`);
    expect(notInUse).not.toContain(await focused());
  });
});
