/**
 * Search endue's window as its page shows and hides itself. The page says it shows each time its list
 * is drawn, which may be long after the shell showed the window: it brings back only a window that it
 * hid itself (a command ran, and failed). One the shell hid meanwhile (its key again, another app in
 * front) stays hidden.
 */
export function palettePresence(ask: (command: "palette_hide" | "palette_present") => void) {
  let hidItself = false;
  return {
    /** The shell showed the window. */
    opened() {
      hidItself = false;
    },
    /** The page shows itself, or hides. */
    visible(shows: boolean) {
      if (!shows) ask("palette_hide");
      else if (hidItself) ask("palette_present");
      hidItself = !shows;
    },
  };
}
