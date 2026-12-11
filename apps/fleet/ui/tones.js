// Fleet's tones (ADR 0543): one of the app's own WAV files (ui/tones, made by tones.mjs), played by
// Fleet's page. Where the page may not start audio by itself the tone is skipped and the notice
// still shows; automated browsers stay silent, as the first run's sounds do.

/**
 * @param {Window & typeof globalThis} win
 * @returns {(tone: string) => void}
 */
export function createPlayer(win) {
  if (win.navigator.webdriver || typeof win.Audio !== "function") return () => {};
  return (tone) => {
    try {
      const audio = new win.Audio(new URL(`./tones/${tone}.wav`, import.meta.url).href);
      void audio.play().catch(() => {});
    } catch {
      // No audio here: the notice says it without.
    }
  };
}
