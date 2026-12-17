import type { Frame } from "@playwright/test";

/**
 * Serialise an app frame's `#root` as a render tree without layout boxes: glyph positions depend on
 * fonts, but their opacity, transform, filter and visibility depend only on the clock, so this tree
 * is the same on every OS (ADR 0011). Numbers in those values are kept to three decimals: engines
 * print them to different precisions (WebKit to six places, Chromium to six significant digits), and
 * a thousandth of a pixel or of opacity never shows. What `floating` matches keeps no transform: an
 * idle float follows the clock's whole time, which depends on how many steps a wait took to see a
 * control, not on what the test does.
 */
export async function frameTree(frame: Frame, floating?: string): Promise<string> {
  const tree = await frame.evaluate((floating) => {
    const styles = ["display", "visibility", "opacity", "transform", "filter", "color"];
    const number = /(?<![\w.])-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
    const rounded = (value: string) =>
      value.replace(number, (n) => String(Math.round(Number(n) * 1000) / 1000 || 0));
    const attributes = ["role", "aria-live", "aria-hidden", "data-scene", "data-state", "hidden"];
    const walk = (el: Element): Record<string, unknown> => {
      const computed = getComputedStyle(el);
      const node: Record<string, unknown> = { tag: el.tagName.toLowerCase() };
      if (el.id) node.id = el.id;
      const className = el.getAttribute("class");
      if (className) node.class = className;
      for (const name of attributes) {
        const value = el.getAttribute(name);
        if (value !== null) node[name] = value;
      }
      node.style = Object.fromEntries(
        styles.map((name) => [
          name,
          name === "transform" && floating && el.matches(floating)
            ? "floats"
            : rounded(computed.getPropertyValue(name)),
        ]),
      );
      const text = [...el.childNodes]
        .filter((child) => child.nodeType === Node.TEXT_NODE)
        .map((child) => child.textContent ?? "")
        .join("");
      if (text.trim()) node.text = text;
      const children = [...el.children].filter((c) => c.tagName !== "SCRIPT").map(walk);
      if (children.length > 0) node.children = children;
      return node;
    };
    const root = document.querySelector("#root");
    if (!root) throw new Error("no #root in the app frame");
    return walk(root);
  }, floating);
  return `${JSON.stringify(tree, null, 2)}\n`;
}
