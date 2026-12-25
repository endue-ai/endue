/** What a part of a space could not read or change, for its error panel (docs/design/errors.md). */
import type { ErrorPanel } from "../../failure";
import type { Lang } from "../../shell/copy";
import { endueText } from "./copy";

/** A read that failed; "Try again" does it once more. */
export const unread = (lang: Lang, error: unknown, retry?: () => void): ErrorPanel => ({
  title: endueText(lang, "sideUnread"),
  error,
  ...(retry && { retry }),
});

/** A change that did not go through. What the person wrote is still in its place. */
export const unchanged = (lang: Lang, error: unknown): ErrorPanel => ({
  title: endueText(lang, "sideRowFailed"),
  error,
});

/** An answer about something of another space: as good as not there. */
export const elsewhere = (): Error =>
  Object.assign(new Error("The answer is about another space."), { code: "not_found" });
