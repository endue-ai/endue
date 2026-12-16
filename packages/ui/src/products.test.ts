// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { productName, productText } from "./product-name";
import { PRODUCT_SCALE, PRODUCTS, productSize, splitProducts } from "./products";

describe("endue's product words", () => {
  it("has a mark for AI, Space, Live, OS and ID, in endue.ai's boxes", () => {
    expect(Object.values(PRODUCTS).map((mark) => mark.word)).toEqual([
      "AI",
      "Space",
      "Live",
      "OS",
      "ID",
    ]);
    // endue.ai's wordmarks: the outline's bounds and 10 font units round them.
    expect(PRODUCTS.space.box).toEqual([122, -712, 1984, 956]);
    expect(PRODUCTS.id.box).toEqual([35, -722, 1067, 839]);
    for (const mark of Object.values(PRODUCTS)) expect(mark.d).toMatch(/^M[\d -]/);
    expect(PRODUCT_SCALE).toBe(1.45);
  });

  it("sizes a mark in ems of the text round it, reaching below the baseline as its letters do", () => {
    // Space: 1984 by 956 units at 1.45 times the text; its p reaches 244 units below.
    expect(productSize("space")).toEqual({ width: 2.877, height: 1.386, below: 0.354 });
    expect(productSize("id").below).toBe(0.17);
  });

  it("finds every product's name and nothing that only looks like one", () => {
    expect(splitProducts("Sign in with endue ID")).toEqual([
      "Sign in with ",
      { product: "id", name: "endue ID" },
    ]);
    expect(splitProducts("endue ID로 로그인")).toEqual([
      { product: "id", name: "endue ID" },
      "로 로그인",
    ]);
    expect(splitProducts("It also stops in endue ID and endue OS.")).toEqual([
      "It also stops in ",
      { product: "id", name: "endue ID" },
      " and ",
      { product: "os", name: "endue OS" },
      ".",
    ]);
    expect(splitProducts("endue AI's default")[0]).toEqual({ product: "ai", name: "endue AI" });
    for (const plain of ["endue.ai", "endue IDs", "Endue ID", "endue", "a Space", ""])
      expect(splitProducts(plain)).toEqual([plain]);
  });

  it("draws a name as endue and its mark, read and copied as the name", () => {
    const name = productName("space");
    expect(name.className).toBe("desk-product");
    expect(name.dataset.product).toBe("space");
    expect(name.textContent).toBe("endue Space");
    const svg = name.querySelector("svg");
    expect(svg?.getAttribute("viewBox")).toBe("122 -712 1984 956");
    expect(svg?.getAttribute("width")).toBe("2.877em");
    expect(svg?.getAttribute("height")).toBe("1.386em");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("fill")).toBe("currentColor");
    expect(svg?.style.color).toBe("var(--desk-product-ink, var(--desk-product-mark))");
    expect(svg?.style.verticalAlign).toBe("-0.354em");
    expect(svg?.style.transform).toContain("rotate(-4deg)");
    expect(svg?.querySelector("path")?.getAttribute("d")).toBe(PRODUCTS.space.d);
    const word = name.querySelector<HTMLElement>(".desk-product-word");
    expect(word?.textContent).toBe("Space");
    expect(word?.style.fontSize).toBe("0px");
  });

  it("keeps text without a name a string, and puts text with one in a single span", () => {
    expect(productText("Brain · local")).toBe("Brain · local");
    const line = productText("endue AI did not answer");
    if (typeof line === "string") throw new Error("expected the name drawn");
    expect(line.tagName).toBe("SPAN");
    expect(line.textContent).toBe("endue AI did not answer");
    expect(line.querySelector(".desk-product")?.getAttribute("data-product")).toBe("ai");
    expect(line.childNodes[1]?.textContent).toBe(" did not answer");
  });
});
