// What an agent's act reaches in a web view's page (ADR 0974, `web_page.js`, `web_page.rs`): the
// element's kind and name as `read` writes them, whether it is a link that leads to another page or
// a password's field, the button Return presses for a field, and the part of the page it stands in:
// its lines, how many buttons it has and which of its fields hold something. The core reads from it
// what the act may cost (`core_web_named.rs`); this only tells what is there.
globalThis.__deskPageNamed = ({
  squash,
  clip,
  whole,
  typeOf,
  kindOf,
  nameOf,
  labelled,
  textOf,
}) => {
  /** The most buttons and links a question has: a part with more is a page. */
  const BUTTONS = 6;
  /** How far above the element its part may begin. */
  const UP = 8;
  const MOST = { lines: 40, name: 300 };
  const PRESSED =
    'a[href],button,summary,input[type="submit"],input[type="button"],input[type="image"],[role="button"]';
  const DIALOG = 'dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]';
  const WRITTEN = 'textarea,input,[contenteditable=""],[contenteditable="true"],[role="textbox"]';

  const said = (text) => whole(clip(squash(text), MOST.name));
  const up = (el) => el.parentElement ?? el.getRootNode()?.host ?? null;

  /** Whether `el` is a link a press only follows to another page of the web. */
  function leads(el) {
    const link = el.closest?.("a[href],area[href]");
    if (!link || link.getAttribute("role") === "button" || link.hasAttribute("onclick"))
      return false;
    try {
      const to = new URL(link.getAttribute("href"), document.baseURI);
      const here = new URL(document.baseURI);
      const web = to.protocol === "http:" || to.protocol === "https:";
      return web && to.href.split("#")[0] !== here.href.split("#")[0];
    } catch {
      return false;
    }
  }

  /** The largest part round `el` that may be one question or one form, up to its dialog. */
  function partOf(el) {
    let part = null;
    let holder = up(el);
    for (let at = 0; holder && at < UP; at += 1, holder = up(holder)) {
      if (holder.querySelectorAll(PRESSED).length > BUTTONS) break;
      part = holder;
      if (holder.matches(DIALOG) || holder === document.body) break;
    }
    return part;
  }

  /** The part's lines without what can be pressed in them, each a heading or not. */
  function linesOf(part) {
    const names = part.matches(DIALOG) ? [{ text: said(labelled(part)), heading: true }] : [];
    const lines = textOf(part)
      .split("\n")
      .map((line) => line.replace(/\[e\d+ [^\]]*\]/g, " "))
      .map((line) => ({
        text: said(line.replace(/^\s*(#+|-) /, "")),
        heading: /^\s*#+ /.test(line),
      }));
    return [...names, ...lines].filter((line) => line.text !== "").slice(0, MOST.lines);
  }

  const holds = (el) => {
    if (el.localName === "input" && (kindOf(el) !== "field" || typeOf(el) === "password"))
      return false;
    return squash("value" in el ? el.value : el.textContent) !== "";
  };

  /** The name of the button a one-line field's form presses for Return. */
  function submitOf(el) {
    if (el.localName !== "input") return null;
    const form = el.form ?? el.closest("form");
    const all = Array.from(
      form?.querySelectorAll('button,input[type="submit"],input[type="image"]') ?? [],
    );
    const button = all.find((b) => b.localName === "input" || (b.type || "submit") === "submit");
    return button ? said(nameOf(button, "button")) : null;
  }

  const searches = (el) =>
    typeOf(el) === "search" ||
    el.getAttribute("role") === "searchbox" ||
    el.closest('search,[role="search"]') !== null;

  /** What an act on `el` reaches; nothing has the keys where there is no `el`. */
  return (el) => {
    if (!el) return { kind: "", name: "" };
    const kind = kindOf(el) ?? "item";
    const part = partOf(el);
    return {
      kind,
      name: said(nameOf(el, kind)),
      leads: leads(el),
      searches: kind === "field" && searches(el),
      secret: kind === "field" && typeOf(el) === "password",
      submit: kind === "field" ? submitOf(el) : null,
      buttons: part?.querySelectorAll(PRESSED).length ?? 0,
      lines: part ? linesOf(part) : [],
      written: Array.from(part?.querySelectorAll(WRITTEN) ?? [])
        .filter(holds)
        .map((field) => said(nameOf(field, "field"))),
    };
  };
};
