// Eris's island over other apps, on the real desk: it rests folded in the menu bar's strip (ADR 0968)
// and comes down with her question in words and its buttons (ADR 0974), and a press on one answers
// it (ADR 0920). The press goes from the island's page through the shell to the desk's page, which
// once knew nothing of it: her question stayed, and the tests of each page alone saw nothing wrong.
// On the default edges what drops under her seat stands in one column (`shell/under-seat.ts`). She
// presses a button of a page served here: nothing is paid. The brain is examples/brain-echo, which
// calls the tool a line names.
import type { ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { $, browser, expect } from "@wdio/globals";
import { bridgeAs } from "../support/compositor";
import {
  BRAINS,
  brainSays,
  closeBrains,
  openBrains,
  press,
  shellReady,
  waitForData,
} from "../support/desk";
import { startEcho } from "../support/echo";
import { inIsland } from "../support/pages";
import { run, windowUntil } from "../support/windows";

const BROWSER = "endue.browser";
/** A built-in app that may show a notice (`ui:notify`). */
const NOTIFIER = "endue.terminal";
/** The tallest strip the island fills at rest (`apps/eris/ui/hud-size.js`). */
const STRIP = 48;
/** The room between two that stand under her seat (`shell/under-seat.ts`). */
const GAP = 8;
const PAGE = `<!doctype html><title>Shop</title><body><h1>Shop</h1>
<p><button id="pay">Pay $99</button> <span id="paid">Paid 0 times</span></p>
<script>let n = 0;
pay.addEventListener("click", () => (paid.textContent = "Paid " + ++n + " times"));</script>`;

/** Say `text` to Eris on the talk line, as the keys would. */
const tell = (text: string) =>
  browser.execute((text: string) => {
    const input = document.querySelector<HTMLInputElement>("#composer-input");
    if (!input) return false;
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // The last choice says it to Eris.
    for (const key of ["ArrowUp", "Enter"])
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    return true;
  }, text);

/** What the island shows: null for a part that does not show. */
const island = () =>
  inIsland(() =>
    browser.execute(() => {
      const shown = (id: string) => {
        const el = document.getElementById(id);
        return el && !el.closest("[hidden]") ? (el.textContent ?? "").trim() : null;
      };
      const root = document.getElementById("hud");
      return {
        rests: root?.hasAttribute("data-rest") === true,
        down: root?.hasAttribute("data-open") === true,
        height: root?.offsetHeight ?? 0,
        words: [shown("hud-standing-line"), shown("hud-line")].filter(Boolean).join(" "),
        yes: shown("hud-yes"),
        no: shown("hud-no"),
      };
    }),
  );
type Island = Awaited<ReturnType<typeof island>>;

/** Wait until `is` holds of what `read` answers: that answer. */
async function until<T>(what: string, read: () => Promise<T>, is: (now: T) => boolean): Promise<T> {
  let now = await read();
  const holds = async () => {
    now = await read();
    return is(now);
  };
  // Her answer to a press on the island stays as long as it takes to read before it folds.
  const wait = browser.waitUntil(holds, { timeout: 40_000, interval: 250 });
  await wait.catch(() => {
    throw new Error(`${what}: ${JSON.stringify(now)}`);
  });
  return now;
}
const islandUntil = (what: string, is: (now: Island) => boolean) =>
  until(`the island never ${what}`, island, is);
/** Wait until she has answered: her next line starts a turn of its own. */
const answered = () =>
  until(
    "Eris never answered",
    () => browser.execute(() => document.querySelector<HTMLElement>(".eris")?.dataset.state),
    (state) => state !== "thinking",
  );

describe("eris: her island over other apps", () => {
  let echo: ChildProcess | undefined;
  let shop: Server | undefined;
  let host = "";
  let pays = "";

  const page = () => run("endue.browser.read") as Promise<{ text: string }>;

  before(async () => {
    echo = await startEcho();
    shop = createServer((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE);
    });
    await new Promise<void>((done) => shop?.listen(0, "127.0.0.1", done));
    host = `127.0.0.1:${(shop.address() as AddressInfo).port}`;
    await shellReady();
    // Asked to check what she did (ADR 0671), the echo brain says its line again and presses twice.
    await run("desk.settings.set", { key: "desk.eris.check", value: false });
    await openBrains();
    await press(`${BRAINS} [data-key=brain-echo]`);
    type Settings = { desk?: Record<string, unknown> };
    const picked = (value: unknown) => {
      const desk = (value as Settings | undefined)?.desk;
      return desk?.["brain.use"] === "echo" && desk["eris.check"] === false;
    };
    await waitForData("settings.json", picked, "the echo brain, and no check");
    await browser.waitUntil(async () => !(await brainSays()).includes("not connected"), {
      timeoutMsg: "the echo brain never connected",
    });
    await closeBrains();
    await run("desk.apps.open", { app: BROWSER });
    await windowUntil(BROWSER, (w) => w.focused === true, "the Browser's window is in use");
    await run("endue.browser.go", { url: `http://${host}/` });
    const button = /\[(e\d+) button "Pay \$99"\]/u.exec((await page()).text)?.[1];
    if (!button) throw new Error(`the page names no Pay button:\n${(await page()).text}`);
    pays = `tool endue_browser_click: ${JSON.stringify({ ref: button })}`;
  });

  after(() => {
    echo?.kill();
    shop?.close();
  });

  it("rests folded in the menu bar's strip", async () => {
    const now = await islandUntil("rested", ({ rests, height }) => rests && height > 0);
    expect(now).toMatchObject({ down: false, yes: null, no: null });
    expect(now.height).toBeLessThanOrEqual(STRIP);
  });

  it("asks in words, and a press on Allow goes on with it", async () => {
    expect(await tell(pays)).toBe(true);
    const asked = await islandUntil("asked", ({ yes }) => yes !== null);
    expect([asked.down, asked.yes, asked.no]).toEqual([true, "Allow", "Don't allow"]);
    expect(asked.words).toContain("Pay $99");
    expect(asked.words).toContain(host);
    expect(asked.words).not.toMatch(/[{}]/u);
    expect((await page()).text).toContain("Paid 0 times");
    await inIsland(() => press("#hud-yes"));
    await until("a press on Allow did nothing", page, ({ text }) => text.includes("Paid 1 times"));
  });

  it("a press on Don't allow leaves it undone, and it folds again", async () => {
    await answered();
    expect(await tell(pays)).toBe(true);
    // A payment is asked about each time (ADR 0974).
    await islandUntil("asked again", ({ yes }) => yes !== null);
    await inIsland(() => press("#hud-no"));
    const now = await islandUntil("folded", ({ rests, down }) => rests && !down);
    expect(now.yes).toBe(null);
    expect((await page()).text).toContain("Paid 1 times");
  });

  it("stands her answers and a notice in one column on the desk", async () => {
    await run("desk.settings.set", { key: "desk.shell.edges", value: "eris" });
    for (const title of ["One", "Two"])
      await run("desk.eris.card", {
        title,
        seconds: 120,
        blocks: [{ type: "lead", text: "The downloads are public." }],
      });
    await press(".ea-fold");
    await $(".ea-pill").waitForExist();
    await bridgeAs(NOTIFIER, "ui.notify", {
      title: "Probe counted to forty, and wrote down what is left to do",
      level: "info",
      scope: { permission: "ui:notify" },
    });
    // How far under the one before it each of the two stands, once all three show.
    const gaps = () =>
      browser.execute(() => {
        const [seat, answers, notice] = [
          ".eris-seat",
          ".eris-answers",
          ".desk-status[data-level]",
        ].map((selector) => document.querySelector(selector)?.getBoundingClientRect());
        if (!seat?.height || !answers?.height || !notice?.height) return null;
        return [answers.top - seat.bottom, notice.top - answers.bottom].map(Math.round);
      });
    // Her answers fold first: the notice comes up after them.
    const apart = (now: number[] | null) => now?.every((gap) => gap === GAP) === true;
    await until("her answers and the notice never stood in one column", gaps, apart);
  });
});
