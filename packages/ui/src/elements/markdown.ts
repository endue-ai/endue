import { Base, element, shadow } from "./base";
import { css } from "./markdown-css";
import { type Align, type Block, type Inline, type Item, parseBlocks } from "./markdown-parse";
import { followLanguage, uiWord } from "./words";

/** What `desk-link` carries: the link's address, for the page to open (or not). */
export type DeskLinkDetail = { href: string };

/** Where the page has the picture an address names: a URL to load, or nothing, then or later. */
export type DeskMarkdownImages = (
  address: string,
) => string | undefined | Promise<string | undefined>;

/**
 * `<desk-markdown>`: its `source` (a property, or the attribute) as a small CommonMark subset:
 * headings, paragraphs, emphasis, strong, strikethrough, inline and fenced code, lists in lists, tasks,
 * tables, quotes, rules and links. It builds nodes with `createElement` and `textContent` only: raw
 * HTML stays text, and links (http, https, mailto) carry no `href`, so the frame never navigates. Enter
 * or a click on one fires `desk-link` ({@link DeskLinkDetail}). An image is its alt text and loads
 * nothing, unless the page's `images` ({@link DeskMarkdownImages}) answers a URL for its address.
 */
export class DeskMarkdown extends Base {
  static readonly styles = css;
  static readonly observedAttributes = ["source"];
  readonly #body = element("div", { class: "body", part: "body" });
  readonly #hrefs = new WeakMap<Node, string>();
  #boxes: HTMLElement[] = [];
  #source = "";
  #images: DeskMarkdownImages | null = null;

  constructor() {
    super();
    shadow(this, css, [this.#body]);
    this.#body.addEventListener("click", (event) => this.#follow(event));
    this.#body.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.#follow(event);
    });
    followLanguage(this, () => this.#name());
  }

  get source(): string {
    return this.#source;
  }

  set source(source: string) {
    this.#source = source;
    this.#draw();
  }

  get images(): DeskMarkdownImages | null {
    return this.#images;
  }

  set images(images: DeskMarkdownImages | null) {
    this.#images = images;
    if (this.#source) this.#draw();
  }

  attributeChangedCallback(_name: string, _old: string | null, value: string | null): void {
    this.source = value ?? "";
  }

  #draw(): void {
    this.#boxes = [];
    this.#body.replaceChildren();
    fill(this.#body, parseBlocks(this.#source), (block) => this.#block(block));
    this.#name();
  }

  /** Say what each task's box shows, in the page's language. */
  #name(): void {
    for (const box of this.#boxes) {
      const word = uiWord(this, box.hasAttribute("data-done") ? "task.done" : "task.open");
      box.setAttribute("aria-label", word);
    }
  }

  #block(block: Block): HTMLElement {
    switch (block.kind) {
      case "heading":
        return this.#with(`h${block.level}`, block.children);
      case "paragraph":
        return this.#with("p", block.children);
      case "rule":
        return element("hr");
      case "code": {
        const pre = element("pre");
        const code = element("code");
        code.textContent = block.text;
        pre.append(code);
        return pre;
      }
      case "quote":
        return fill(element("blockquote"), block.blocks, (inner) => this.#block(inner));
      case "list": {
        const list = element(block.ordered ? "ol" : "ul");
        if (block.start !== 1) list.setAttribute("start", String(block.start));
        return fill(list, block.items, (item) => this.#item(item));
      }
      case "table": {
        const table = element("table");
        const head = element("thead");
        const row = (cells: Inline[][], tag: string) =>
          fill(element("tr"), cells, (cell, at) => this.#cell(tag, cell, block.align[at]));
        head.append(row(block.head, "th"));
        table.append(
          head,
          fill(element("tbody"), block.rows, (cells) => row(cells, "td")),
        );
        const box = element("div", { class: "table" });
        box.append(table);
        return box;
      }
    }
  }

  #cell(tag: string, children: Inline[], align: Align = ""): HTMLElement {
    const cell = this.#with(tag, children);
    if (align) cell.setAttribute("data-align", align);
    if (tag === "th") cell.setAttribute("scope", "col");
    return cell;
  }

  #item({ done, children, blocks }: Item): HTMLElement {
    const item = element("li");
    if (done !== undefined) {
      item.setAttribute("class", "task");
      const box = element("span", {
        class: "box",
        role: "img",
        ...(done ? { "data-done": "" } : {}),
      });
      this.#boxes.push(box);
      item.append(box);
    }
    fill(item, children, (child) => this.#inline(child));
    return fill(item, blocks, (block) => this.#block(block));
  }

  #with(tag: string, children: Inline[]): HTMLElement {
    return fill(element(tag), children, (child) => this.#inline(child));
  }

  #inline(inline: Inline): Node {
    switch (inline.kind) {
      case "text":
        return document.createTextNode(inline.text);
      case "em":
      case "strong":
        return this.#with(inline.kind, inline.children);
      case "strike":
        return this.#with("del", inline.children);
      case "code": {
        const code = element("code");
        code.textContent = inline.text;
        return code;
      }
      case "image":
        return this.#picture(inline.alt || nameOf(inline.address), inline.address);
      case "link": {
        const link = this.#with("a", inline.children);
        link.setAttribute("role", "link");
        link.setAttribute("tabindex", "0");
        this.#hrefs.set(link, inline.href);
        return link;
      }
    }
  }

  /** The picture the page has for `address`, or its `words` where it has none or it does not load. */
  #picture(words: string, address: string): HTMLElement {
    const alt = element("span", { class: "alt" });
    alt.textContent = words;
    const picture = (url: string) => {
      const image = element("img", { alt: words, loading: "lazy", decoding: "async" });
      image.addEventListener("error", () => image.replaceWith(alt));
      image.setAttribute("src", url);
      return image;
    };
    const found = this.#images?.(address);
    if (typeof found === "string" && found) return picture(found);
    if (typeof found === "object")
      found.then(
        (url) => {
          // Drawn again since, or gone: nothing loads for a page nobody sees.
          if (url && alt.parentNode) alt.replaceWith(picture(url));
        },
        () => {},
      );
    return alt;
  }

  #follow(event: Event): void {
    for (let at = event.target as Node | null; at && at !== this.#body; at = at.parentNode) {
      const href = this.#hrefs.get(at);
      if (href === undefined) continue;
      event.preventDefault();
      const detail: DeskLinkDetail = { href };
      this.dispatchEvent(new CustomEvent("desk-link", { bubbles: true, detail }));
      return;
    }
  }
}

/** `node` with what `draw` makes of each of `parts` in it, one by one: a long note has a great many. */
function fill<T>(node: HTMLElement, parts: T[], draw: (part: T, at: number) => Node): HTMLElement {
  parts.forEach((part, at) => {
    node.append(draw(part, at));
  });
  return node;
}

/** The file's name in an image's address, for an image with no words of its own. */
function nameOf(address: string): string {
  if (/^data:/i.test(address)) return "";
  const name =
    address
      .replace(/[?#].*$/s, "")
      .split("/")
      .pop() ?? "";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}
