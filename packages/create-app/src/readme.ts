// What every template's README shares: the title, the id and how to check and test the folder.

import type { AppOptions } from "./template";

export const FENCE = "```";

/** The README's opening: the name, what it does and the id. */
export function heading({ id, name, description }: AppOptions, otherwise: string): string[] {
  return [
    `# ${name}`,
    "",
    description ?? otherwise,
    "",
    `Id: \`${id}\`. Ids are lowercase and reverse-domain; use a domain you own before you publish.`,
    "",
  ];
}

/** "Check and test it": `endue app validate` and `endue app test`, and what the test runs on. */
export function checkSection(test: string): string[] {
  return [
    "## Check and test it",
    "",
    "From the app folder:",
    "",
    `${FENCE}bash`,
    "endue app validate .",
    "endue app test .",
    FENCE,
    "",
    test,
    "",
    "Guide: `docs/apps/authoring.md` in the endue repository.",
    "",
  ];
}

/** "Run it": the folder as a dev app of a running desk. */
export function devSection(after: string): string[] {
  return [
    "## Run it",
    "",
    "From the endue repository, run endue with this folder as a dev app:",
    "",
    `${FENCE}bash`,
    "DESK_DEV_APPS=/path/to/this/folder just dev",
    FENCE,
    "",
    after,
    "",
  ];
}
