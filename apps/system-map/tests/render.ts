import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { mountPage } from "../ui/page.js";
import { snapshot } from "../ui/topology.js";

type Page = Partial<Parameters<typeof mountPage>[1]>;

/** The page with the map of a reading. jsdom has no layout, so the stage is told its size. */
export async function render(
  reports: Record<string, unknown>,
  page: Page = {},
  { width, height } = { width: 1280, height: 700 },
) {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  const stage = find("#stage");
  Object.defineProperty(stage, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(stage, "clientHeight", { value: height, configurable: true });
  const mounted = mountPage(document, {
    collect: async () => snapshot(reports),
    allowed: async () => true,
    supported: true,
    t: (key: string) => key,
    ...page,
  });
  await vi.waitFor(() => find("#scene [data-spot]"));
  return mounted;
}

export function find<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw Error(`${selector} is missing`);
  return found;
}

export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

/** The button of an item on the map, by the name it shows. */
export function spot(name: string) {
  const found = all("#scene [data-spot]").filter(
    (button) => button.querySelector(".name")?.textContent === name,
  );
  if (found.length !== 1) throw Error(`${name} is there ${found.length} times`);
  return found[0] as HTMLElement;
}
