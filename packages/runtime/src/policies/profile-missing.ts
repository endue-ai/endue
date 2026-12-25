/**
 * The apps a profile turns on that the desk does not have (ADR 0911): one notice on a switch names
 * them, with an Install action for each official one (`desk.apps.install-official`, which installs
 * only on the person's press). The switch turns on what it has and installs nothing; the quiet apply
 * of a start says nothing.
 */
import type { Language } from "@endue-ai/bridge";
import { moduleText } from "../i18n/messages";
import type { NoticeInput } from "../notify";
import type { OfficialApp } from "../official/catalog";
import { INSTALL_OFFICIAL, neededOf } from "../official/needed";
import * as catalogs from "./catalogs";

const text = moduleText("policies", catalogs);
/** The most Install actions one notice carries; the rest are named in its body. */
const ACTIONS = 3;

/** The notice for `missing`, the ids profile `name` turns on that are not installed; none for none. */
export function missingNotice(
  name: string,
  missing: readonly string[],
  language: Language,
  catalog?: readonly OfficialApp[],
): NoticeInput | undefined {
  if (missing.length === 0) return undefined;
  const needed = [...new Set(missing)].map((id) => neededOf(id, [], language, catalog));
  const apps = needed.map((one) => one.name).join(", ");
  const actions = needed
    .filter((one) => one.official)
    .slice(0, ACTIONS)
    .map((one) => ({
      label: text(language, "appInstall", { app: one.name }),
      command: INSTALL_OFFICIAL,
      args: { app: one.app },
    }));
  return {
    caller: "desk",
    title: text(language, "profileMissing", { profile: name }),
    body: text(language, "profileMissingBody", { apps }),
    level: "warning",
    ...(actions.length ? { actions } : {}),
  };
}

/** Say what profile `name` turns on that `installed` (each listed app by id) lacks. */
export function tellMissing(
  profile: { name: string; apps?: { enabled?: readonly string[] } },
  installed: ReadonlyMap<string, boolean>,
  language: Language,
  notify: (input: NoticeInput) => void,
): void {
  const missing = (profile.apps?.enabled ?? []).filter((app) => !installed.has(app));
  const notice = missingNotice(profile.name, missing, language);
  if (notice) notify(notice);
}
