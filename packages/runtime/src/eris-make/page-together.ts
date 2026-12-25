/**
 * What a page of an app Eris makes does while its app is used together with a friend (ADR 0964), as
 * a classic script after the `desk` object of `page.ts`. The desk hands the page what a friend
 * changed as `desk:stored`; `desk.watch(key, (value, { by, touched }) => …)` draws it, one state after
 * the other, never while letters are being put together (Korean, Japanese), and once it is drawn the
 * page says which one it has (`desk:seen`), so that the next `desk.save` is known to build on it.
 * `desk.light(element, by, isNew)` lights what changed in her gold and puts the friend's name at its
 * end. A page that watches nothing is loaded again, once nobody types in it. What a page was made
 * with is saved nowhere until somebody changes it: before it goes to a friend the page saves it
 * (`desk:keep`). Over the page stands who uses it (`desk:together`), in an element with
 * `data-desk-together` where the page has one. An app made before gets the script when it is shared
 * (`withTogether`).
 */

/** What is left of a name in a store key: a-z, 0-9, dots, dashes; nothing of one in Korean. */
export const ASCII_KEY = `(name) => String(name).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 64) || "data"`;

/**
 * What a key a page names is kept under: the same for `load`, `save` and `watch`. A name in other
 * letters ends in a number made of the whole of it, so "할 일" and "장보기" are two keys, not one.
 */
export const KEY_OF = `(name) => {
    const said = String(name).normalize("NFC").toLowerCase();
    const kept = (${ASCII_KEY})(said);
    if (!/[^ -~]/.test(said)) return kept;
    let sum = 5381;
    for (const letter of said) sum = (sum * 33 + letter.codePointAt(0)) >>> 0;
    return kept.slice(0, 50) + "-" + sum.toString(36);
  }`;

export const TOGETHER_SCRIPT = `<script>
(() => {
  const desk = window.desk;
  // As the page itself keeps its names: one made before there was a number in them says none.
  const key = desk.keyOf || (${ASCII_KEY});
  const turn = () => new Promise((done) => setTimeout(done, 0));
  const watching = new Map(), waiting = new Map(), used = new Set(), busy = new Set();
  // What the page shows of a key nothing was saved under yet: the list it was made with.
  const first = new Map();
  const { load, save } = desk;
  desk.load = async (name, fallback) => {
    used.add(key(name));
    const value = await load(name, fallback);
    if (value === fallback && value !== undefined && value !== null) first.set(key(name), value);
    return value;
  };
  desk.save = (name, value) => { first.delete(key(name)); return save(name, value); };
  let composing = false;
  addEventListener("compositionstart", () => { composing = true; }, true);
  addEventListener("compositionend", () => { composing = false; }, true);
  const composed = () => composing
    ? new Promise((done) => addEventListener("compositionend", () => setTimeout(done, 0), { capture: true, once: true }))
    : undefined;
  let leaving = false;
  const again = () => {
    if (leaving) return;
    leaving = true;
    const go = () => {
      const at = document.activeElement;
      const typing = document.hasFocus() && at && (at.matches("input, textarea, select") || at.isContentEditable);
      if (typing) setTimeout(go, 1000);
      else location.reload();
    };
    go();
  };
  // One state of a key after the other, and only the newest of those that came meanwhile.
  const hand = async (at) => {
    if (busy.has(at)) return;
    busy.add(at);
    while (waiting.has(at)) {
      await composed();
      const { n, value, by, touched } = waiting.get(at);
      waiting.delete(at);
      const handlers = [...(watching.get(at) || [])];
      if (!handlers.length) {
        if (used.has(at)) again();
        break;
      }
      for (const handler of handlers) {
        try { await handler(value, { by, touched: touched || [] }); }
        catch (why) { reportError(why); }
      }
      // What a handler saved goes first: it does not have this state in it.
      await turn();
      parent.postMessage({ type: "desk:seen", n }, "*");
    }
    busy.delete(at);
  };
  let mine;
  const people = (line) => {
    const there = document.querySelector("[data-desk-together]");
    if (!line) {
      // The page's own place for it stays, empty.
      if (mine) mine.remove();
      else if (there) there.textContent = "";
      mine = undefined;
      return;
    }
    const words = there || document.createElement("p");
    if (!there) {
      words.className = "desk-together";
      words.setAttribute("data-desk-together", "");
      document.body.prepend(words);
      mine = words;
    }
    if (words.textContent !== line) words.textContent = line;
  };
  addEventListener("message", (event) => {
    const told = event.data;
    if (event.source !== parent || !told) return;
    if (told.type === "desk:together") people(told.line);
    else if (told.type === "desk:keep") for (const [at, value] of [...first]) desk.save(at, value);
    else if (told.type === "desk:stored") { waiting.set(told.key, told); hand(told.key); }
  });
  desk.watch = (name, handler) => {
    const at = key(name);
    const handlers = watching.get(at) || new Set();
    watching.set(at, handlers.add(handler));
    return () => { handlers.delete(handler); };
  };
  desk.light = (element, by, isNew) => {
    if (!element) return;
    element.classList.remove("desk-lit", "is-new");
    void element.offsetWidth;
    element.classList.add("desk-lit", ...(isNew ? ["is-new"] : []));
    element.addEventListener("animationend", (event) => {
      if (event.animationName === "desk-lit") element.classList.remove("desk-lit", "is-new");
    });
    if (!by) return;
    const name = element.querySelector(":scope > .desk-by") || document.createElement("span");
    name.className = "desk-by";
    name.textContent = by;
    if (!name.isConnected) element.append(name);
  };
})();
</script>`;

/** The end of the desk object's script, in every page Eris made. */
const DESK_END = /window\.desk = \(\(\) => \{[\s\S]*?\n\}\)\(\);\n<\/script>/;

/** `html` with the script, for a page made before there was one; as it is where it has one or is
 * no page of hers. */
export function withTogether(html: string): string {
  if (html.includes("desk:together")) return html;
  return html.replace(DESK_END, (desk) => `${desk}\n${TOGETHER_SCRIPT}`);
}
