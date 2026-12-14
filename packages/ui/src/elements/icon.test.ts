import { beforeEach, describe, expect, it } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import { ICONS } from "../icons";
import { defineElements } from "./index";
import { queryAll, reset } from "./test-dom";

defineElements();

function mount(attributes: Record<string, string>) {
  const element = document.createElement("desk-icon");
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.append(element);
  const root = element.shadowRoot as unknown as Element;
  const [svg] = queryAll(root, (el) => el.localName === "svg");
  const paths = () => queryAll(root, (el) => el.localName === "path");
  return { element, svg: svg as Element, paths };
}

describe("desk-icon", () => {
  beforeEach(reset);

  it("draws the named icon as a line icon in the text colour", () => {
    const { element, svg, paths } = mount({ name: "folder" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("fill")).toBe("none");
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("stroke-width")).toBe("2");
    expect(svg.getAttribute("stroke-linecap")).toBe("round");
    expect(svg.getAttribute("stroke-linejoin")).toBe("round");
    expect(paths().map((p) => p.getAttribute("d"))).toEqual([ICONS.folder]);
    // An icon beside its words says nothing of its own.
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(element.hasAttribute("role")).toBe(false);

    element.setAttribute("name", "terminal");
    expect(paths().map((p) => p.getAttribute("d"))).toEqual([ICONS.terminal]);
  });

  it("is 16 across, or the 12, 14 or 20 its control asks for", () => {
    const { element, svg } = mount({ name: "folder" });
    expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["16", "16"]);
    for (const size of ["12", "14", "20"]) {
      element.setAttribute("size", size);
      expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual([size, size]);
    }
    element.setAttribute("size", "37");
    expect(svg.getAttribute("width")).toBe("16");
  });

  it("is an image with a name when it stands alone", () => {
    const { element, svg } = mount({ name: "folder", label: "Folder" });
    expect(element.getAttribute("role")).toBe("img");
    expect(element.getAttribute("aria-label")).toBe("Folder");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    element.removeAttribute("label");
    expect(element.hasAttribute("role")).toBe(false);
    expect(element.hasAttribute("aria-label")).toBe(false);
  });

  it("draws nothing for a name the set lacks", () => {
    const { paths } = mount({ name: "no-such-icon" });
    expect(paths()).toEqual([]);
  });
});
