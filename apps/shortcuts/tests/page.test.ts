// The Shortcuts page (ADR 0640) on the SDK's test host: it lists what desk.shortcuts.list answers,
// keeps the person's choice in the app's setting `chosen` (a new one asks first), runs a chosen one
// when the person tries it, and off macOS says where to turn instead of listing anything.
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { commandOf, createShortcuts, phrasesIn, type Row } from "../ui/shortcuts.js";
import { catalogs, say } from "./say";

const MOVIE = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MORNING = "11111111-2222-3333-4444-555555555555";

async function mount(options: { mac?: boolean; chosen?: unknown; failing?: boolean } = {}) {
  const runs: string[] = [];
  const shown: Row[][] = [];
  const said: { text: string; failed: boolean; error?: unknown; retry?: () => void }[] = [];
  let unsupported = false;
  const view = {
    rows: (rows: Row[]) => shown.push(rows),
    unsupported: () => {
      unsupported = true;
    },
    loading: () => {},
    status: (text: string) => said.push({ text, failed: false }),
    failed: (text: string, error: unknown, retry?: () => void) =>
      said.push({ text, failed: true, error, retry }),
  };
  const host = createTestHost({
    appId: "endue.shortcuts",
    messages: { folder: "messages", catalogs },
    grants: [{ permission: "cmd:invoke", ids: ["desk.shortcuts.*"] }],
    settings: options.chosen === undefined ? {} : { chosen: options.chosen },
    commands: {
      "desk.shortcuts.list": () => {
        if (options.failing) throw new Error("the list failed");
        return {
          shortcuts: [
            { id: MOVIE, name: "영화 모드" },
            { id: MORNING, name: "Morning" },
          ],
        };
      },
      [commandOf(MOVIE)]: () => {
        runs.push(MOVIE);
        return { shortcut: "영화 모드", output: "Lights dimmed" };
      },
    },
  });
  let app: ReturnType<typeof createShortcuts> | undefined;
  let settings: { get(key: string): Promise<unknown> } | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        settings = ctx.settings;
        app = createShortcuts(ctx as never, view, { mac: options.mac ?? true });
        await app.load();
      },
    },
    host.transport,
  );
  await host.settle();
  if (!app || !settings) throw new Error("endue.shortcuts did not mount");
  const chosen = () => (settings as { get(key: string): Promise<unknown> }).get("chosen");
  return { app, shown, said, runs, chosen, unsupported: () => unsupported, host };
}

it("lists every shortcut with the person's choice", async () => {
  const chosen = [{ id: MORNING, name: "Morning", tier: "now", phrases: ["good morning"] }];
  const { shown } = await mount({ chosen });
  expect(shown.at(-1)).toEqual([
    { id: MOVIE, name: "영화 모드", on: false, tier: "ask", phrases: [] },
    { id: MORNING, name: "Morning", on: true, tier: "now", phrases: ["good morning"] },
  ]);
});

it("a chosen shortcut renamed in Shortcuts takes its new name when the page opens", async () => {
  const chosen = [{ id: MOVIE, name: "Movie night", tier: "now", phrases: ["불 꺼"] }];
  const { chosen: kept, shown } = await mount({ chosen });
  expect(await kept()).toEqual([{ id: MOVIE, name: "영화 모드", tier: "now", phrases: ["불 꺼"] }]);
  expect(shown.at(-1)?.[0]).toMatchObject({ name: "영화 모드", on: true });
});

it("turning one on keeps it asking first; the tier and the words are saved", async () => {
  const { app, chosen, said } = await mount();
  await app.choose(MOVIE, true);
  expect(await chosen()).toEqual([{ id: MOVIE, name: "영화 모드", tier: "ask", phrases: [] }]);
  expect(said.at(-1)).toEqual({ text: say("status.saved"), failed: false });
  await app.tier(MOVIE, "now");
  await app.phrases(MOVIE, " 영화 모드 틀어, movie time,, 영화 모드 틀어\n불 꺼 ");
  expect(await chosen()).toEqual([
    {
      id: MOVIE,
      name: "영화 모드",
      tier: "now",
      phrases: ["영화 모드 틀어", "movie time", "불 꺼"],
    },
  ]);
  await app.choose(MOVIE, false);
  expect(await chosen()).toEqual([]);
});

it("a shortcut stands in for a setting, doing one thing to it, until it is taken back", async () => {
  const start = [{ id: MOVIE, name: "영화 모드", tier: "now", phrases: ["불 꺼"] }];
  const { app, chosen, shown } = await mount({ chosen: start });
  await app.standsIn(MOVIE, "night-shift", "on");
  const kept = [{ ...start[0], control: "night-shift", does: "on" }];
  expect(await chosen()).toEqual(kept);
  expect(shown.at(-1)?.[0]).toMatchObject({ control: "night-shift", does: "on", on: true });
  // Its words and its tier stay as they are changed, and so does what it stands in for.
  await app.tier(MOVIE, "ask");
  await app.phrases(MOVIE, "밤 모드");
  expect(await chosen()).toEqual([{ ...kept[0], tier: "ask", phrases: ["밤 모드"] }]);
  await app.standsIn(MOVIE, "night-shift", "input");
  expect(await chosen()).toMatchObject([{ control: "night-shift", does: "input" }]);
  await app.standsIn(MOVIE, "", "input");
  expect(await chosen()).toEqual([{ ...start[0], tier: "ask", phrases: ["밤 모드"] }]);
  expect(shown.at(-1)?.[0]).not.toHaveProperty("control");
  // Off the choice, it stands in for nothing: a shortcut chosen again starts afresh.
  await app.standsIn(MOVIE, "focus", "off");
  await app.choose(MOVIE, false);
  await app.choose(MOVIE, true);
  expect(await chosen()).toEqual([{ id: MOVIE, name: "영화 모드", tier: "ask", phrases: [] }]);
});

it("a setting or an act this page does not know is left out of what it draws", async () => {
  const entry = { id: MOVIE, name: "영화 모드", tier: "ask", phrases: [] };
  for (const odd of [
    { control: "airplane-mode", does: "on" },
    { control: "night-shift", does: "toggle" },
    { control: "night-shift" },
    { control: 7, does: ["on"] },
  ]) {
    const { shown } = await mount({ chosen: [{ ...entry, ...odd }] });
    expect(shown.at(-1)?.[0], JSON.stringify(odd)).not.toHaveProperty("control");
  }
});

it("Try runs the chosen shortcut's command and says what it printed", async () => {
  const { app, runs, said } = await mount({
    chosen: [{ id: MOVIE, name: "영화 모드", tier: "ask", phrases: [] }],
  });
  await app.try(MOVIE);
  expect(runs).toEqual([MOVIE]);
  expect(said.at(-1)).toEqual({
    text: say("status.printed", { name: "영화 모드", output: "Lights dimmed" }),
    failed: false,
  });
  // One not chosen has no command to run: the failure is said, as an error.
  await app.try(MORNING);
  expect(said.at(-1)?.failed).toBe(true);
});

it("off macOS it says where to turn and lists nothing", async () => {
  const { shown, unsupported } = await mount({ mac: false });
  expect(unsupported()).toBe(true);
  expect(shown).toEqual([]);
});

it("a list that fails is said as an error with the way back", async () => {
  const { shown, said } = await mount({ failing: true });
  expect(shown).toEqual([]);
  expect(said.at(-1)).toMatchObject({ text: say("error.list"), failed: true });
  expect(String(said.at(-1)?.error)).toContain("the list failed");
  expect(said.at(-1)?.retry).toBeTypeOf("function");
});

it("the person's words are split at commas and new lines, each once", () => {
  expect(phrasesIn("a, b\nc,, a ")).toEqual(["a", "b", "c"]);
  expect(phrasesIn("x".repeat(81))).toEqual([]);
});
