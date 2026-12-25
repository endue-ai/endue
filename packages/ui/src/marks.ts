/**
 * An app's mark (ADR 0944): the icon the app names, on a tile in the colour of the work that icon
 * stands for (icon-hues.ts). The desk draws an app's face with it wherever it names one (the launcher,
 * a window's title, a notice), so the same app looks the same everywhere; a page that names another
 * app draws it too.
 */
import { type AppHue, hueOfIcon } from "./icon-hues";
import { iconPicture } from "./icon-picture";
import { hasIcon, type IconName } from "./icons";

/** The desk's own app Eris, whose mark is hers and no app's to take: her gold on a plain tile. */
export const ERIS_APP = "endue.eris";

/** What a mark shows. */
export interface AppFace {
  /** A name of the desk's icon set; with none, the letters. */
  icon?: IconName;
  /** The icon's, or Eris's own; with none, the tile is plain. */
  hue?: AppHue | "eris";
  /** The app's letters, for an app that names no icon of the set. */
  letters: string;
}

/** What is known of an app: its id, the name it goes by, and the icon its manifest names. */
export interface AppOfFace {
  id: string;
  name?: string | undefined;
  icon?: string | null | undefined;
}

/**
 * An app's letters: one for a one-word name, two for more, so that two apps with no icon of their own
 * differ (Git and Git Studio).
 */
export const appLetters = (name: string): string =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("")
    .toUpperCase() || "?";

/**
 * An app's face, by the icon its manifest names. One the set lacks is no icon, so a manifest written
 * for another build still gives a whole face.
 */
export function appFace({ id, name, icon }: AppOfFace): AppFace {
  const known = icon && hasIcon(icon) ? icon : undefined;
  const hue = id === ERIS_APP ? "eris" : known && hueOfIcon(known);
  // An app that goes by its id alone is told by what the id ends in: every one of a maker's begins alike.
  const called = name?.trim() && name !== id ? name : id.slice(id.lastIndexOf(".") + 1);
  return {
    ...(known ? { icon: known } : {}),
    ...(hue ? { hue } : {}),
    letters: appLetters(called),
  };
}

/**
 * How large a mark is: 16 in a row, a tab or a menu; 24 in a window's title or a sidebar; 32 beside a
 * notice or a question; 48 in the launcher; 64 where the app is the subject.
 */
export type AppMarkSize = "xs" | "sm" | "md" | "lg" | "xl";

/** What stands at a mark's corner: how many, that something failed, or that it waits for the person. */
export interface AppBadge {
  text: string;
  tone?: "danger" | "attention";
}

/** Letters as wide as they are high: two of them reach from edge to edge of a small tile. */
const WIDE = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** What a tile of `size` has room for of an app's letters: a row's for one, a title's for one if it is wide. */
function fitting(letters: string, size: AppMarkSize): string {
  const one = size === "xs" || (size === "sm" && WIDE.test(letters));
  return one ? ([...letters][0] ?? "") : letters;
}

/**
 * The mark of `face`, with `badge` at its corner. It says nothing to assistive technology: the app's
 * name stands beside it, and what a badge means is in the words there too.
 */
export function appMark(
  face: AppFace,
  size: AppMarkSize = "sm",
  badge?: AppBadge,
  doc: Document = document,
): HTMLSpanElement {
  const mark = doc.createElement("span");
  mark.className = `desk-app-mark is-${size}`;
  if (face.hue) mark.setAttribute("data-hue", face.hue);
  mark.setAttribute("aria-hidden", "true");
  if (face.icon) {
    const picture = iconPicture(face.icon, 16, doc);
    picture.setAttribute("data-icon", face.icon);
    mark.append(picture);
  } else mark.textContent = fitting(face.letters, size);
  if (badge) {
    const corner = doc.createElement("span");
    corner.className = `desk-app-badge${badge.tone ? ` is-${badge.tone}` : ""}`;
    corner.textContent = badge.text;
    mark.append(corner);
  }
  return mark;
}
