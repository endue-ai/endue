// What one page's failure costs the desk's other pages: nothing. A spec that ends a page on purpose
// compares the pages before and after with these.

interface Page {
  state: string;
  loads?: number | null;
}

/** The desk's pages by surface, its windows' own among them, and how many browsers are open. */
export interface Pages {
  browsers: number;
  surfaces: Record<string, Page>;
  pages?: Record<string, Page>;
}

// A page out of sight goes to sleep in its own time, whatever fails meanwhile, and closes its browser:
// 10 s after it loaded for something that needed it (`LOADING_MS`, packages/runtime/src/frames).
const SLEEPS = "Asleep { hidden: true }";
const AWAKE = "Live { hidden: true }";

const all = ({ surfaces, pages }: Pages): Record<string, Page> => ({ ...surfaces, ...pages });

/** Every page but the one that `failed`: whether it loaded again, died or sleeps in sight. */
export const others = (desk: Pages, failed: string): string[] =>
  Object.entries(all(desk))
    .filter(([surface]) => surface !== failed)
    .map(([surface, { loads, state }]) => {
      return `${surface} ${loads ?? "-"} ${state === SLEEPS ? AWAKE : state}`;
    })
    .sort();

/** The browsers open, and those that closed as their page went to sleep out of sight. */
export const browsers = (desk: Pages): number =>
  desk.browsers + Object.values(all(desk)).filter(({ state }) => state === SLEEPS).length;
