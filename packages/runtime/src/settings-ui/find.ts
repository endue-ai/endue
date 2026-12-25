/**
 * desk.settings.find: the palette's Settings group (#304), a palette provider the desk defines
 * itself (`policies/palette.ts`). The sections whose words hold the query (at the tab that has them),
 * then the rows: the one for the palette's own key in Input (`global-key.ts`) and those drawn from
 * what apps and the core declare (`declared.ts`). Each opens Settings at its place and row
 * (`revealRow`).
 */

import { type SettingsLanguage, settingsText } from "./copy";
import { type DeclaredDeps, declaredRows } from "./declared";
import { PALETTE_KEY } from "./global-key";
import {
  findPlace,
  SECTION_NAME,
  type SettingsSection,
  type SettingsTab,
  TAB_NAME,
} from "./places";

export const FIND = "desk.settings.find";
export const OPEN = "desk.settings.open";
/** As many results as a provider gives when the palette asks for no number (`providers.js`). */
const LIMIT = 5;

export interface FindDeps {
  hub: DeclaredDeps["hub"];
  language: SettingsLanguage;
}

interface Found {
  id: string;
  title: string;
  detail: string;
  kind: "setting";
  actions: {
    command: string;
    title: string;
    args: { section: SettingsSection; tab?: SettingsTab; row?: string };
  }[];
}

/** The sections and rows whose words hold every word of `query`, sections first, at most `limit`. */
export function settingsResults(query: string, deps: FindDeps, limit = LIMIT): Found[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(deps.language, key);
  const result = (id: string, title: string, detail: string, args: Found["actions"][0]["args"]) =>
    ({
      id,
      title,
      detail,
      kind: "setting",
      actions: [{ command: OPEN, title: tr("openInSettings"), args }],
    }) satisfies Found;
  // A section, or the tab of it the words are on: "Eris › Brain".
  const sections = findPlace(query).map(({ section, tab }) =>
    result(
      tab ? `settings:${section}:${tab}` : `settings:${section}`,
      [tr(SECTION_NAME[section]), tab && tr(TAB_NAME[tab])].filter(Boolean).join(" › "),
      tr("title"),
      tab ? { section, tab } : { section },
    ),
  );
  const own = {
    key: PALETTE_KEY,
    title: tr("paletteKey"),
    group: "",
    section: "keyboard" as const,
    words: [PALETTE_KEY, tr("paletteKey"), tr("paletteKeyHint"), "shortcut global hotkey"]
      .join(" ")
      .toLowerCase(),
  };
  const rows = [own, ...declaredRows(deps.hub, undefined, deps.language)]
    .filter((row) => words.every((word) => row.words.includes(word)))
    .map((row) =>
      result(
        `setting:${row.key}`,
        row.title,
        [`${tr("title")} › ${tr(SECTION_NAME[row.section])}`, row.group]
          .filter(Boolean)
          .join(" · "),
        { section: row.section, row: row.key },
      ),
    );
  return [...sections, ...rows].slice(0, Math.max(1, Math.min(limit, 50)));
}

/** The control of setting `key` in `within`: a declared row's (`setting-<key>`), or a hand-written
 * row's own (`eris-seen`). */
const controlOf = (within: ParentNode, key: string) =>
  within.querySelector<HTMLElement>(`[data-key="setting-${CSS.escape(key)}"]`) ??
  within.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);

/** Whether `within` has the row of setting `key`. */
export const hasRow = (within: ParentNode, key: string): boolean => controlOf(within, key) !== null;

/** Bring the row of setting `key` into sight in `within` and give its control the focus. */
export function revealRow(within: ParentNode, key: string): boolean {
  const control = controlOf(within, key);
  if (!control) return false;
  const row = control.closest<HTMLElement>(".settings-row") ?? control;
  for (const other of within.querySelectorAll(".settings-row.found"))
    other.classList.remove("found");
  row.classList.add("found");
  row.scrollIntoView({ block: "center" });
  control.focus({ preventScroll: true });
  return true;
}
