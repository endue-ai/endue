/**
 * What a coding agent is told when Eris hands it an app to build (ADR 0952): what to write and
 * where, what a page may use and the limits the desk's check holds it to, so what comes out passes
 * the same check as an app Eris writes herself, and how the desk tries the page before the person
 * is offered it (ADR 0958); then, when the check refused its last try, the reasons; and last, the
 * person's request as Eris put it. Pure.
 */
import { COMMANDS } from "./made-commands";
import { HOSTS_MOST, MARKS } from "./made-permissions";
import { LIMITS, SIZE } from "./model";
import { ANSWER, PAGE } from "./specs";
import { TRIAL_SETTLE_MS } from "./trial";

export interface Brief {
  /** The app's name, as the person approved it. */
  name: string;
  /** What Eris asks for, in her words. */
  request: string;
  /** The folder holds the app as it is under current/. */
  seeded?: boolean;
  /** Go on from what is in the folder (the person's Try again from here). */
  again?: boolean;
  /** Why the desk's check refused the last try. */
  fix?: readonly string[];
}

const PARTS = `When you are done, the top of this folder holds these files, and the desk reads nothing else of it:
- make.json: {"description", "icon", "width", "height", "commands", "permissions"}, each as below and each optional.
- index.html: the page, the inside of <body> or a whole HTML document.
- style.css, optional: CSS for the page.
- script.js, optional: JavaScript run as a module after the page is parsed; top-level await works.
Each part is one file: the desk loads no other file, image, font or module from this folder. Put pictures in as SVG or data: URLs.`;

/** The command the brief shows as an example, which the check takes as it stands. */
export const EXAMPLE = {
  name: "add-one",
  title: "Add one",
  description: "Adds one to the count and answers the new count.",
  args: { type: "object", properties: {} },
};

const MAKE = `make.json:
- description: one sentence on what the app does, in the person's language.
- icon: one of tasks, note, clock, table, bars, calendar, star, book.
- width and height: the window's size in pixels.
- commands: [{"name", "title", "description", "args"}], what the app answers in the palette and as tools for agents, such as ${JSON.stringify(EXAMPLE)}. name is lowercase English words joined by hyphens, such as add-task; title is what the palette shows, in the person's language; args is a JSON Schema object. The page answers each with desk.on(name, async (args) => result), called at the top of script.js before any await.
- permissions: {"calendar": "read" or "change", "files": "read" or "change", "hosts": ["api.example.com"]}, only what the app needs. The person reviews it all before its first use.
- ${MARKS}`;

const limits = () =>
  `Limits the desk's check holds it to: index.html at most ${LIMITS.html} characters, style.css ${LIMITS.css}, script.js ${LIMITS.js}; the description ${LIMITS.description}; width and height from ${SIZE.least} to ${SIZE.most}; at most ${COMMANDS.most} commands and ${HOSTS_MOST} hosts.`;

/** How the desk tries the page before the person is offered it (`trial.ts`). */
export const TRIAL = `Before the person is offered Install, the desk opens the page where only it sees it: at the size make.json declares, with an empty store, every permission denied as a person may deny it, and no network. ${TRIAL_SETTLE_MS / 1000} seconds after it loads, the desk turns it back when it shows nothing at all (no text, no control and nothing drawn), when an error or a rejection went uncaught, when its security policy blocked something, or when a command make.json declares has no desk.on by then. A denial makes desk.fetch, desk.events, desk.saveEvent, desk.pick, desk.read and desk.write throw plain words: catch it where you call them and show on the page what the person can do, on purpose, rather than swallowing every error.`;

const SEEDED =
  "current/ holds the app as it is now: current/app.json says what it declares and current/index.html is its page as the desk saved it, with the desk's own lines in its head. Read them, write the new version at the top of the folder without those lines, and leave current/ as it is.";

const AGAIN =
  "This folder holds what an earlier try left. Go on from it: keep what works, finish what is missing.";

/** The whole prompt the agent is given. */
export function briefOf(brief: Brief): string {
  const parts = [
    `You are building one app for the endue desk, named "${brief.name}". Work only in this folder: nothing outside it is yours to read or change, and the network reaches only your own service.`,
    PARTS,
    limits(),
    PAGE,
    ANSWER,
    MAKE,
    TRIAL,
    ...(brief.seeded ? [SEEDED] : []),
    ...(brief.again ? [AGAIN] : []),
    ...(brief.fix?.length
      ? [
          `The desk's check refused what you wrote last time:\n${brief.fix.map((why) => `- ${why}`).join("\n")}\nFix that and keep the rest.`,
        ]
      : []),
    `The person's request, as Eris put it:\n${brief.request.trim()}`,
  ];
  return parts.join("\n\n");
}
