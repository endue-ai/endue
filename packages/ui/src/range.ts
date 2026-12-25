/**
 * A slider's drawn fill (ADR 0895). `.desk-range` draws its track and its handle from `--at`, the
 * share of the way it stands, which CSS cannot read from the input itself: `fillRange` keeps it.
 */

/** The share of the way from `min` to `max` that `value` stands at, 0 to 1. */
export function shareOf(value: number, min: number, max: number): number {
  const share = (value - min) / (max - min);
  return Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : 0;
}

/**
 * Keep the fill of `input` (`<input type="range" class="desk-range">`) with where it stands while
 * the person moves it. Call the function it returns after setting its value, or an end, in code.
 */
export function fillRange(input: HTMLInputElement): () => void {
  const fill = () => {
    // A range without its ends runs from 0 to 100, as the engine has it.
    const end = (given: string, usual: number) => (given === "" ? usual : Number(given));
    const at = shareOf(Number(input.value), end(input.min, 0), end(input.max, 100));
    input.style.setProperty("--at", at.toFixed(4));
  };
  input.addEventListener("input", fill);
  fill();
  return fill;
}
