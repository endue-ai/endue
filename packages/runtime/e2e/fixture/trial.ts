// The trial pages of app-trial.spec.ts (ADR 0958): pages of apps Eris made, as the trial opens them
// (src/eris-make/trial.ts), each with a way it goes. The fixture server (vite.config.ts) serves them
// at /apps/local.trial-<kind>/index.html, under the app frames' CSP and the sandbox a page at the
// top of the trial's browser keeps. Never shipped.
import { appOf, readMake } from "../../src/eris-make/model";
import { type FrameTheme, trialPage } from "../../src/eris-make/trial";

/** The theme the trial plays the desk with: a background no theme of the desk has. */
export const THEME: FrameTheme = {
  scheme: "light",
  contrast: "normal",
  reducedMotion: true,
  variables: { "--desk-bg": "rgb(1, 2, 3)" },
  fonts: [],
};

const COUNT = { name: "count", title: "Count" };
const ADD = { name: "add-task", title: "Add a task" };

/** Each page: what she wrote and the commands it declares. */
const KINDS: Record<string, { html: string; js?: string; commands?: Array<typeof COUNT> }> = {
  // Reads what it keeps first, then answers both: since #2012 a page may add its handlers late.
  good: {
    html: '<ul id="tasks"></ul>',
    js: `
const tasks = await desk.load("tasks", []);
await desk.save("tasks", [...tasks, "first"]);
document.getElementById("tasks").replaceChildren(...(await desk.load("tasks", [])).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
desk.on("add-task", () => 1);
setTimeout(() => desk.on("count", () => 0), 800);
`,
    commands: [ADD, COUNT],
  },
  throws: { html: "<p>Hello</p>", js: 'throw new Error("Broken on purpose");' },
  blank: { html: "<div></div>" },
  // Reaches for the network it asked for, with no catch: the trial refuses the permission.
  refused: {
    html: "<p>Weather</p>",
    js: 'const answer = await desk.fetch("https://api.weather.test/today");\ndocument.body.append(answer.text);',
  },
  // Declares a command its page never answers.
  missing: { html: "<p>Count</p>", js: "", commands: [COUNT] },
  // Draws on a canvas alone, no words: a drawing board starts so.
  canvas: { html: '<canvas width="40" height="40"></canvas>' },
};

/** The trial page of `kind`, or undefined for a kind there is none of. */
export function trialFixture(kind: string): string | undefined {
  const page = KINDS[kind];
  if (!page) return undefined;
  const app = `local.trial-${kind}`;
  const made = readMake({
    name: `Trial ${kind}`,
    html: page.html,
    ...(page.js ? { js: page.js } : {}),
    ...(page.commands ? { commands: page.commands } : {}),
    ...(kind === "refused" ? { permissions: { hosts: ["api.weather.test"] } } : {}),
  });
  const saved = appOf(made, app, "ko", { width: 480, height: 560, icon: "tasks" });
  const text = saved.files[0]?.text ?? "";
  return trialPage(text, { app, language: "ko", theme: THEME });
}
