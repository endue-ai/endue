// The person's iPhone as iPhone Mirroring shows it (ADR 0954): one picture, whose words this computer
// reads. What is asked for is found by its words, however the recognition spaced or misread them, and
// a screen counts once it stands still.

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ text: string, frame: Rect }} Line */
/** @typedef {{ lines: Line[], bounds: Rect }} Words */

/** iPhone Mirroring. */
export const MIRROR = "com.apple.ScreenContinuity";

/** How far over its name the middle of an icon is, in points. */
const ICON = 35;
/** Names of icons that share a row lie this near one line, and a row has this many more. */
const ROW = { apart: 6, others: 2 };
/** A line longer than this is no icon's name. */
const NAME = 14;
/** How long a new screen may take, and how long one may move, in milliseconds. */
const WAIT = { change: 1200, still: 2500, every: 120 };

/** What the mirror says while the phone is still to come. */
const CONNECTING =
  /connecting|연결 중|연결하는 중|接続中|正在连接|正在連接|connexion en cours|verbindung wird/i;

/** `text` as it is compared: no case, no spaces, no marks. */
export const plain = (/** @type {string} */ text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** How many letters `a` and `b` differ by. */
function apart(/** @type {string} */ a, /** @type {string} */ b) {
  const [from, to] = [[...a], [...b]];
  let row = to.map((_, i) => i + 1);
  from.forEach((letter, i) => {
    let corner = i;
    let left = i + 1;
    row = to.map((other, j) => {
      const over = row[j] ?? 0;
      left = Math.min(over + 1, left + 1, corner + (letter === other ? 0 : 1));
      corner = over;
      return left;
    });
  });
  return row.at(-1) ?? from.length;
}

/** How well a line fits what is looked for: 0 is the same, undefined is not at all. */
function fits(/** @type {string} */ line, /** @type {string} */ wanted) {
  if (line === wanted) return 0;
  // A letter in four may be misread, none of a short name's.
  if (apart(line, wanted) <= Math.floor([...wanted].length / 4)) return 1;
  return line.includes(wanted) ? 2 : undefined;
}

/** Where in a line's frame the words looked for are: the recognition may join two buttons. */
function spotIn(/** @type {Line} */ { text, frame }, /** @type {string} */ wanted) {
  const [line, words] = [text.toLowerCase(), wanted.trim().toLowerCase()];
  const from = line.indexOf(words);
  const share = from < 0 ? 0.5 : (from + words.length / 2) / line.length;
  return { x: frame.x + frame.width * share, y: frame.y + frame.height / 2 };
}

/**
 * The line that says `wanted`, and where to press it: the best fit, the shortest of those, and the
 * `nth` from the top when she says which.
 * @param {Line[]} lines
 * @param {string} wanted
 * @param {number} [nth]
 * @returns {{ line: Line, at: Point } | undefined}
 */
export function find(lines, wanted, nth) {
  const words = plain(wanted);
  if (!words) return undefined;
  const near = lines.flatMap((line) => {
    const fit = fits(plain(line.text), words);
    return fit === undefined ? [] : [{ line, fit }];
  });
  const best = Math.min(...near.map(({ fit }) => fit));
  const same = near.filter(({ fit }) => fit === best).map(({ line }) => line);
  const shortest = [...same].sort((a, b) => a.text.length - b.text.length)[0];
  const line = nth === undefined ? shortest : same[nth - 1];
  return line && { line, at: spotIn(line, wanted) };
}

/** The icon of app `name` on a Home Screen: its name in a row of other short names. */
export function icon(/** @type {Line[]} */ lines, /** @type {string} */ name) {
  const found = lines.find((line) => plain(line.text) === plain(name));
  if (!found) return undefined;
  const beside = lines.filter(
    (line) =>
      line !== found &&
      [...line.text].length <= NAME &&
      Math.abs(line.frame.y - found.frame.y) <= ROW.apart,
  );
  if (beside.length < ROW.others) return undefined;
  const { x, width, y } = found.frame;
  return { x: x + width / 2, y: y - ICON };
}

/** Everything the screen says, to tell one screen from another. */
export const said = (/** @type {Words} */ words) => words.lines.map((l) => l.text).join("\n");

/** Whether the phone shows: it says something else than that it is on its way. */
export const connected = (/** @type {Words} */ words) =>
  words.lines.length > 0 && !CONNECTING.test(said(words));

/**
 * @param {{ read: () => Promise<Words>, now: () => number, pause: (ms: number) => Promise<unknown> }} on
 */
export function createScreen({ read, now, pause }) {
  return {
    read,
    /**
     * The words once two readings on end have the same `key`, or the last ones after `most`: a screen
     * that slides in has its words before they are in their place. No key: what is waited for is not
     * there.
     * @param {(words: Words) => string | undefined} key
     * @param {number} [most]
     * @returns {Promise<{ words: Words, there: boolean }>}
     */
    async until(key, most = WAIT.still) {
      const start = now();
      let last;
      for (;;) {
        const words = await read();
        const is = key(words);
        if (is !== undefined && is === last) return { words, there: true };
        if (now() - start >= most) return { words, there: is !== undefined };
        last = is;
        await pause(WAIT.every);
      }
    },

    /** The words once they are not `before` any more, or after a while when nothing changed. */
    async changed(/** @type {string} */ before) {
      const start = now();
      for (;;) {
        const words = await read();
        if (said(words) !== before || now() - start >= WAIT.change) return words;
        await pause(WAIT.every);
      }
    },
  };
}
