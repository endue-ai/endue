// Next and previous on the transport: the playlist's entry, else the chapter.

/**
 * @param {{ model(): import("./player.js").Model | null, media(): { currentTime: number } | null,
 *   act(name: string): unknown, seekTo(time: number): void }} parts
 */
export function createNavigate({ model, media, act, seekTo }) {
  /** Next or previous: the playlist's entry, else the chapter; false when there is neither. */
  return (/** @type {number} */ step) => {
    const now = model();
    if ((now?.playlist?.rows.length ?? 0) > 1) {
      act(step > 0 ? "next" : "previous");
      return true;
    }
    const chapters = now?.chapters ?? [];
    const playing = media();
    if (chapters.length === 0 || !playing) return false;
    const at = playing.currentTime;
    const index = chapters.findLastIndex((c) => c.start <= at + 0.5);
    const target =
      step > 0
        ? chapters[index + 1]
        : chapters[Math.max(0, at - (chapters[index]?.start ?? 0) > 3 ? index : index - 1)];
    if (target) seekTo(target.start);
    return true;
  };
}
