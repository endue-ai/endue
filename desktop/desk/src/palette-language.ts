// The native palette window speaks the desk's language (ADR 0250). As with the theme
// (`palette-theme.ts`), the main window keeps the language in force in the app's storage, and the
// palette host reads it when its frame says hello and hears each change.
import { type Language, resolveLanguage } from "@endue-ai/bridge";

/** Where the main window keeps the language in force for the palette window. */
export const KEPT_LANGUAGE = "desk.palette.language";

/**
 * The palette's catalogs for its frame's desk:init. A page asks for `/<app id>/<folder>/<language>.json`;
 * the palette's files are the binary's own, under `_desk/palette/` (`palette_assets.rs`).
 */
export const CATALOGS = "../_desk/palette/messages";

/** The main window's state, as far as the palette needs it. */
export interface LanguageSource {
  get(): { lang: Language };
  watch(select: (state: { lang: Language }) => Language, listener: () => void): () => void;
}

/** Main window: keep the language in force for the palette window, now and on every change. */
export function sendLanguageToPalette(
  source: LanguageSource,
  storage: Pick<Storage, "setItem"> = localStorage,
): () => void {
  const send = () => storage.setItem(KEPT_LANGUAGE, source.get().lang);
  send();
  return source.watch((state) => state.lang, send);
}

/** Palette window: the language now, and each change posted to its frame as desk:language. */
export function followDeskLanguage(
  post: (message: unknown) => void,
  win: Window = window,
): { current(): Language } {
  // Nothing kept yet: the system's, as on a desk that has no choice.
  const read = (kept: string | null) => resolveLanguage(kept ?? undefined, win.navigator.languages);
  const current = () => read(win.localStorage.getItem(KEPT_LANGUAGE));
  win.addEventListener("storage", ({ key, newValue }) => {
    if (key === KEPT_LANGUAGE) post({ type: "desk:language", language: read(newValue) });
  });
  return { current };
}
